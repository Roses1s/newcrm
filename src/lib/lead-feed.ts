// Загрузка ленты чаттера лида: примечания (с файлами) + история изменений.

import { prisma } from "@/lib/db";
import { authorOrDeleted } from "@/lib/mappers";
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
    }));
}

/** Лента лида, новые записи сверху. */
export async function getLeadFeed(leadId: string): Promise<FeedItem[]> {
  const [comments, events] = await Promise.all([
    prisma.comment.findMany({ where: { leadId }, include: NOTE_INCLUDE }),
    prisma.leadEvent.findMany({ where: { leadId }, include: { author: AUTHOR } }),
  ]);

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
  return items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
