// Загрузка ленты чаттера лида или заявки: примечания (с файлами) + история.
// Чаттер заявки (0.13) — записи с orderId этой заявки; чаттер лида — записи
// без orderId. Смены статуса заявок в чаттере лида не показываются (0.14,
// в т.ч. старые записи до 0.13) — только в чаттере самой заявки.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { FEED_FIELDS, ORDER_STATUS_FIELD_PREFIX, isFeedField } from "@/lib/feed-fields";
import { authorOrDeleted } from "@/lib/mappers";
import { compareFeedItems } from "@/lib/feed-order";
import type { AttachmentDTO, FeedItem, FieldChange } from "@/lib/types";

export const ATTACHMENT_SELECT = {
  id: true,
  fileName: true,
  mimeType: true,
  size: true,
  createdAt: true,
} as const;

export function toAttachmentDTO(a: {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: Date;
}): AttachmentDTO {
  return { ...a, createdAt: a.createdAt.toISOString() };
}

const AUTHOR = { select: { id: true, name: true } } as const;

export const NOTE_INCLUDE = {
  author: AUTHOR,
  attachments: { select: ATTACHMENT_SELECT, orderBy: { createdAt: "asc" } },
} as const;

export function toNoteItem(c: {
  id: string;
  text: string;
  createdAt: Date;
  editedAt: Date | null;
  author: { id: string; name: string } | null;
  authorName: string | null;
  attachments: { id: string; fileName: string; mimeType: string; size: number; createdAt: Date }[];
}): FeedItem {
  return {
    kind: "note",
    id: c.id,
    createdAt: c.createdAt.toISOString(),
    author: authorOrDeleted(c.author, c.authorName),
    text: c.text,
    editedAt: c.editedAt ? c.editedAt.toISOString() : null,
    attachments: c.attachments.map(toAttachmentDTO),
  };
}

function parseChanges(value: unknown): FieldChange[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
    .map((c) => ({
      field: String(c.field ?? ""),
      from: c.from == null ? null : String(c.from),
      to: c.to == null ? null : String(c.to),
    }))
    // Правки информации о клиенте (старые записи) не показываем.
    .filter((c) => isFeedField(c.field));
}

/**
 * id видимых событий истории: с текстом (заявки) или хотя бы с одним
 * видимым изменением (этап, ответственный, статус заявки).
 * Фильтр в SQL — чтобы постраничная загрузка не «спотыкалась» о скрытые записи.
 */
/** Старые записи о создании заявки (до 0.15.2) — в ленте скрыты. */
const ORDER_CREATED_LEAD = "Создана заявка №%";
const ORDER_CREATED_ORDER = "Заявка создана%";

async function visibleEventIds(
  leadId: string,
  before: FeedCursor | null,
  take: number,
  orderId: string | null,
): Promise<string[]> {
  const fields = FEED_FIELDS as string[];
  const prefix = `${ORDER_STATUS_FIELD_PREFIX}%`;
  const older = before
    ? Prisma.sql`AND ("createdAt" < ${new Date(before.createdAt)} OR ("createdAt" = ${new Date(before.createdAt)} AND id < ${before.id}))`
    : Prisma.empty;
  const scope = orderId ? Prisma.sql`AND "orderId" = ${orderId}` : Prisma.sql`AND "orderId" IS NULL`;
  // «Статус заявки №N» — только в чаттере заявки. Смена номера заявки
  // в чаттере не показывается (0.14.2), в том числе старые записи 0.14.1.
  const statusField = orderId
    ? Prisma.sql`OR c->>'field' LIKE ${prefix}`
    : Prisma.empty;
  // Записи «Создана заявка №N» (лид) и «Заявка создана» (заявка) не
  // показываются (0.15.2) — с 0.15.2 они и не пишутся, старые скрыты.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "LeadEvent"
    WHERE "leadId" = ${leadId} ${older} ${scope}
      AND (
        (text IS NOT NULL AND text NOT LIKE ${ORDER_CREATED_LEAD} AND text NOT LIKE ${ORDER_CREATED_ORDER})
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(changes::jsonb) = 'array' THEN changes::jsonb ELSE '[]'::jsonb END
          ) AS c
          WHERE c->>'field' = ANY(${fields}) ${statusField}
        )
      )
    ORDER BY "createdAt" DESC, id DESC
    LIMIT ${take}`;
  return rows.map((r) => r.id);
}

/** Сколько записей ленты загружается за раз. */
export const FEED_PAGE_SIZE = 50;

/** Курсор ленты — самая старая из уже загруженных записей. */
export interface FeedCursor {
  createdAt: string;
  id: string;
}

/** Проверка курсора, пришедшего от клиента. */
export function parseFeedCursor(value: unknown): FeedCursor | null {
  if (!value || typeof value !== "object") return null;
  const { createdAt, id } = value as Record<string, unknown>;
  if (typeof createdAt !== "string" || typeof id !== "string" || id.length > 100) return null;
  if (Number.isNaN(Date.parse(createdAt))) return null;
  return { createdAt, id };
}

/**
 * Страница ленты лида (orderId = null) или заявки, новые записи сверху:
 * последние FEED_PAGE_SIZE записей (примечания и история вместе) или записи
 * старше курсора.
 */
export async function getLeadFeed(
  leadId: string,
  before: FeedCursor | null = null,
  orderId: string | null = null,
): Promise<{ items: FeedItem[]; hasMore: boolean }> {
  // Записи «старше курсора» с учётом одинакового времени (сравнение по id).
  const older = before
    ? {
        OR: [
          { createdAt: { lt: new Date(before.createdAt) } },
          { createdAt: new Date(before.createdAt), id: { lt: before.id } },
        ],
      }
    : {};
  const page = {
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    // +1 — чтобы понять, есть ли записи дальше.
    take: FEED_PAGE_SIZE + 1,
  };
  const [comments, eventIds] = await Promise.all([
    prisma.comment.findMany({ where: { leadId, orderId, ...older }, include: NOTE_INCLUDE, ...page }),
    visibleEventIds(leadId, before, page.take, orderId),
  ]);
  const events = eventIds.length
    ? await prisma.leadEvent.findMany({
        where: { id: { in: eventIds } },
        include: { author: AUTHOR },
        orderBy: page.orderBy,
      })
    : [];

  const items: FeedItem[] = [
    ...comments.map(toNoteItem),
    ...events.map(
      (e): FeedItem => ({
        kind: "event",
        id: e.id,
        createdAt: e.createdAt.toISOString(),
        author: authorOrDeleted(e.author, e.authorName),
        text: e.text,
        changes: parseChanges(e.changes),
      }),
    ),
  ];
  items.sort(compareFeedItems);
  return { items: items.slice(0, FEED_PAGE_SIZE), hasMore: items.length > FEED_PAGE_SIZE };
}
