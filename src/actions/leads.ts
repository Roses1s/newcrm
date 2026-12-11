"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { LEAD_INCLUDE, toLeadDTO } from "@/lib/mappers";
import {
  LEAD_SNAPSHOT_SELECT,
  diffLeads,
  logLeadEvent,
  logStageChanges,
  toSnapshot,
} from "@/lib/lead-events";
import { getLeadFeed, NOTE_INCLUDE, parseFeedCursor, toNoteItem } from "@/lib/lead-feed";
import { removeAttachmentFiles, removeLogoFile } from "@/lib/uploads";
import { EDO_OPERATORS, LEAD_LIMITS, MAX_ATTACHMENTS_PER_NOTE, MAX_PRIORITY } from "@/lib/constants";
import { isForeignKeyViolation } from "@/lib/prisma-errors";
import { isFeedField } from "@/lib/feed-fields";
import { ensureManagerStages, normStageName, transferLeads, type StageRow } from "@/lib/stages";
import { findLeadOverlaps, innTakenError } from "@/lib/lead-overlap";
import { storedPhoneKey } from "@/lib/overlap-core";
import { canViewLead, leadEditError } from "@/lib/refusal";
import type { CreateLeadInput, FeedItem, LeadDTO, LeadOverlap, UpdateLeadInput } from "@/lib/types";

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

// Права на лид — src/lib/refusal.ts (0.19.1): лид в отказе только для
// чтения, и для Admin; менять — Admin или ответственный.

/** «YYYY-MM-DD» → Date (UTC-полночь); пусто → null; ошибка → строка. */
function parseNextCallDate(value: unknown): Date | null | string {
  if (value === null || value === undefined || value === "") return null;
  const bad = "«Дата следующего звонка» — некорректная дата";
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return bad;
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return bad;
  const year = d.getUTCFullYear();
  if (year < 2000 || year > 2100) return bad;
  return d;
}

/** Проверка длины полей лида. Возвращает текст ошибки или null. */
function checkLengths(f: { company?: string; contactName?: string | null; phone?: string }): string | null {
  if (f.company && f.company.length > LEAD_LIMITS.company) {
    return `Название компании — не длиннее ${LEAD_LIMITS.company} символов`;
  }
  if (f.contactName && f.contactName.length > LEAD_LIMITS.contactName) {
    return `Контактное лицо — не длиннее ${LEAD_LIMITS.contactName} символов`;
  }
  if (f.phone && f.phone.length > LEAD_LIMITS.phone) {
    return `Телефон — не длиннее ${LEAD_LIMITS.phone} символов`;
  }
  return null;
}

/** Реквизиты лида (ИНН, e-mail, оператор ЭДО, бухгалтер): значение или ошибка. */
type Requisites = { inn?: string | null; email?: string | null; edoOperator?: string | null; accountant?: string | null };

function parseRequisites(input: Requisites): Requisites | string {
  const out: Requisites = {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (input.inn !== undefined) {
    const inn = text(input.inn).replace(/\s+/g, "");
    if (inn && !/^(\d{10}|\d{12})$/.test(inn)) return "ИНН — 10 цифр (организация) или 12 цифр (ИП)";
    out.inn = inn || null;
  }
  if (input.email !== undefined) {
    const email = text(input.email).toLowerCase();
    if (email.length > LEAD_LIMITS.email) return `E-mail — не длиннее ${LEAD_LIMITS.email} символов`;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Некорректный e-mail";
    out.email = email || null;
  }
  if (input.edoOperator !== undefined) {
    const edo = text(input.edoOperator);
    if (edo && !EDO_OPERATORS.some((o) => o.value === edo)) return "Неизвестный оператор ЭДО";
    out.edoOperator = edo || null;
  }
  if (input.accountant !== undefined) {
    const acc = text(input.accountant).replace(/\s+/g, " ");
    if (acc.length > LEAD_LIMITS.accountant) return `Бухгалтер — не длиннее ${LEAD_LIMITS.accountant} символов`;
    out.accountant = acc || null;
  }
  return out;
}

function parsePriority(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 0 || value > MAX_PRIORITY) return null;
  return value;
}

/** Проверка менеджера для назначения лида. Возвращает текст ошибки или null. */
async function checkAssignableManager(id: string): Promise<string | null> {
  const mgr = await prisma.user.findUnique({
    where: { id },
    select: { role: true, isActive: true },
  });
  if (!mgr || mgr.role !== "MANAGER") return "Указанный пользователь не является менеджером";
  if (!mgr.isActive) return "Менеджер отключён — выберите другого";
  return null;
}

function revalidateLead(id?: string) {
  revalidatePath("/leads");
  revalidatePath("/clients");
  revalidatePath("/calls");
  if (id) revalidatePath(`/leads/${id}`);
}

// ---------------------------------------------------------------------------
// Доска: перетаскивание
// ---------------------------------------------------------------------------

/**
 * Сохраняет порядок карточек после перетаскивания.
 * Колонка задаётся id этапа (доска одного менеджера) или названием этапа
 * (общая доска администратора — у каждого лида берётся этап его менеджера
 * с таким названием). Позиция в колонке = индекс в массиве.
 */
export async function reorderLeads(
  columns: { stageId?: string; stageName?: string; ids: string[] }[],
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (!Array.isArray(columns)) return { ok: false, error: "Некорректные данные" };

  const allIds: string[] = [];
  for (const col of columns) {
    if (!col || !Array.isArray(col.ids) || col.ids.some((x) => typeof x !== "string")) {
      return { ok: false, error: "Некорректные данные" };
    }
    allIds.push(...col.ids);
  }
  if (allIds.length === 0) return { ok: true };
  // Один лид — одно место (иначе непонятно, какое сохранить).
  if (new Set(allIds).size !== allIds.length) return { ok: false, error: "Некорректные данные" };

  const leads = await prisma.lead.findMany({
    where: { id: { in: allIds } },
    select: {
      id: true,
      assignedManagerId: true,
      stageId: true,
      position: true,
      stage: { select: { name: true } },
      assignedManager: { select: { name: true } },
    },
  });
  const byId = new Map(leads.map((l) => [l.id, l]));
  for (const id of allIds) {
    const lead = byId.get(id);
    if (!lead) return { ok: false, error: "Лид не найден" };
    const denied = leadEditError(session, lead.assignedManagerId);
    if (denied) return { ok: false, error: denied === "Нет доступа к этому лиду" ? "Нет доступа к одному из лидов" : denied };
  }

  const stagesCache = new Map<string, StageRow[]>();
  async function stagesOf(managerId: string) {
    let list = stagesCache.get(managerId);
    if (!list) {
      list = await ensureManagerStages(prisma, managerId);
      stagesCache.set(managerId, list);
    }
    return list;
  }

  const updates: { id: string; stageId: string; position: number }[] = [];
  const moved: { leadId: string; from: string; to: string }[] = [];
  for (const col of columns) {
    for (let index = 0; index < col.ids.length; index++) {
      const lead = byId.get(col.ids[index])!;
      // Менеджер есть: лиды в отказе отсеяны выше (leadEditError).
      const stages = await stagesOf(lead.assignedManagerId as string);
      const target = col.stageId
        ? stages.find((s) => s.id === col.stageId)
        : typeof col.stageName === "string"
          ? stages.find((s) => normStageName(s.name) === normStageName(col.stageName as string))
          : undefined;
      if (!target) {
        return {
          ok: false,
          error: col.stageName
            ? `У менеджера ${lead.assignedManager?.name ?? "—"} нет этапа «${col.stageName}»`
            : "Этап не найден",
        };
      }
      updates.push({ id: lead.id, stageId: target.id, position: index });
      if (target.id !== lead.stageId) {
        moved.push({ leadId: lead.id, from: lead.stage?.name ?? "—", to: target.name });
      }
    }
  }

  // Только изменившиеся карточки — одним запросом (0.19.6; раньше — UPDATE
  // на каждую карточку колонки). История смены этапа — в той же транзакции:
  // порядок и история сохраняются вместе или не сохраняются вовсе.
  const changed = updates.filter((u) => {
    const lead = byId.get(u.id)!;
    return lead.stageId !== u.stageId || lead.position !== u.position;
  });
  await prisma.$transaction(async (tx) => {
    if (changed.length > 0) {
      const ids = changed.map((u) => u.id);
      const stageIds = changed.map((u) => u.stageId);
      const positions = changed.map((u) => u.position);
      await tx.$executeRaw`
        UPDATE "Lead" AS l
        SET "stageId" = u.s, position = u.p, "updatedAt" = now()
        FROM unnest(${ids}::text[], ${stageIds}::text[], ${positions}::int[]) AS u(id, s, p)
        WHERE l.id = u.id`;
    }
    await logStageChanges(tx, session.userId, moved);
  });
  for (const m of moved) revalidatePath(`/leads/${m.leadId}`);
  if (moved.length) revalidatePath("/clients");

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Чаттер
// ---------------------------------------------------------------------------

/**
 * Чаттер заявки (0.13): orderId должен быть заявкой этого лида.
 * Возвращает id заявки, null (чаттер лида) или false (чужая/несуществующая).
 */
async function orderScope(leadId: string, orderId: unknown): Promise<string | null | false> {
  if (orderId === undefined || orderId === null || orderId === "") return null;
  if (typeof orderId !== "string") return false;
  const order = await prisma.order.findFirst({ where: { id: orderId, leadId }, select: { id: true } });
  return order ? order.id : false;
}

/** Следующая страница ленты лида или заявки (кнопка «Показать ещё»). */
export async function loadMoreFeed(
  leadId: string,
  before: unknown,
  orderId?: string | null,
): Promise<{ ok: boolean; error?: string; items?: FeedItem[]; hasMore?: boolean }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const cursor = parseFeedCursor(before);
  if (!cursor) return { ok: false, error: "Некорректный запрос" };

  const lead = await prisma.lead.findUnique({
    where: { id: typeof leadId === "string" ? leadId : "" },
    select: { id: true, assignedManagerId: true },
  });
  if (!lead) return { ok: false, error: "Лид не найден" };
  // Ленту лида в отказе может читать любой (0.19.1).
  if (!canViewLead(session, lead.assignedManagerId)) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }

  const scope = await orderScope(lead.id, orderId);
  if (scope === false) return { ok: false, error: "Заявка не найдена" };
  // Заявки клиента в отказе видит только Admin.
  if (scope && lead.assignedManagerId === null && session.role !== "ADMIN") {
    return { ok: false, error: "Нет доступа к этой заявке" };
  }
  const page = await getLeadFeed(lead.id, cursor, scope);
  return { ok: true, ...page };
}

/**
 * Добавляет примечание («Лог») в чаттер лида или его заявки: текст и/или
 * ранее загруженные файлы (см. POST /api/leads/<id>/attachments).
 */
export async function addComment(
  leadId: string,
  text: string,
  attachmentIds: string[] = [],
  orderId?: string | null,
): Promise<{ ok: boolean; error?: string; item?: FeedItem }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const lead = await prisma.lead.findUnique({
    where: { id: typeof leadId === "string" ? leadId : "" },
    select: { assignedManagerId: true },
  });
  if (!lead) return { ok: false, error: "Лид не найден" };
  const scope = await orderScope(leadId, orderId);
  // Чаттер заявки клиента в отказе (0.19.1) ведёт Admin — заявки видит и правит он.
  const denied = scope && session.role === "ADMIN" ? null : leadEditError(session, lead.assignedManagerId);
  if (denied) return { ok: false, error: denied };
  if (scope === false) return { ok: false, error: "Заявка не найдена" };

  const ids = Array.isArray(attachmentIds)
    ? Array.from(new Set(attachmentIds.filter((x): x is string => typeof x === "string")))
    : [];
  if (ids.length > MAX_ATTACHMENTS_PER_NOTE) {
    return { ok: false, error: `Не больше ${MAX_ATTACHMENTS_PER_NOTE} файлов в одной записи` };
  }

  const clean = typeof text === "string" ? text.trim() : "";
  if (!clean && ids.length === 0) return { ok: false, error: "Пустой комментарий" };
  if (clean.length > 5000) return { ok: false, error: "Комментарий длиннее 5000 символов" };

  if (ids.length > 0) {
    // Файлы должны быть загружены этим пользователем к этому лиду и ещё не отправлены.
    const pending = await prisma.attachment.count({
      where: { id: { in: ids }, leadId, orderId: scope, commentId: null, uploadedById: session.userId },
    });
    if (pending !== ids.length) {
      return { ok: false, error: "Файл не найден — загрузите его заново" };
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { leadId, orderId: scope, authorId: session.userId, text: clean },
    });
    if (ids.length > 0) {
      await tx.attachment.updateMany({
        where: { id: { in: ids } },
        data: { commentId: comment.id },
      });
    }
    return tx.comment.findUniqueOrThrow({ where: { id: comment.id }, include: NOTE_INCLUDE });
  });

  return { ok: true, item: toNoteItem(created) };
}

/** Изменения файлов сообщения при правке (0.19.16). */
export type CommentFilesEdit = {
  /** Файлы сообщения, которые убрать. */
  remove?: string[];
  /** Новые (загруженные, ещё не отправленные) файлы — в конец списка. */
  add?: string[];
  /** Замена: файл сообщения `from` → новый файл `to` на его месте. */
  replace?: { from: string; to: string }[];
};

const strIds = (v: unknown): string[] | null =>
  v === undefined || v === null
    ? []
    : Array.isArray(v) && v.every((x) => typeof x === "string")
      ? Array.from(new Set(v as string[]))
      : null;

/**
 * Правка сообщения чаттера: текст (0.19.15) и файлы (0.19.16 — убрать,
 * заменить на месте, добавить). Только примечания (не события истории); своё
 * сообщение — автору, любое — Admin. Права на чаттер те же, что при отправке
 * (лид в отказе — только чтение, кроме чаттера заявки у Admin). Лимиты — как при
 * отправке; всё применяется одной транзакцией, убранные файлы удаляются и с
 * диска. Время и место записи не меняются; ставится editedAt («изменено»). В
 * чаттер не пишется; в журнал — «изменено примечание» (старый текст, убранные
 * файлы, сколько добавлено).
 */
export async function editComment(
  leadId: string,
  id: string,
  text: string,
  orderId?: string | null,
  files?: CommentFilesEdit | null,
): Promise<{ ok: boolean; error?: string; item?: FeedItem }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof leadId !== "string" || typeof id !== "string") {
    return { ok: false, error: "Запись не найдена" };
  }

  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { assignedManagerId: true } });
  if (!lead) return { ok: false, error: "Запись не найдена" };
  const scope = await orderScope(leadId, orderId);
  const denied = scope && session.role === "ADMIN" ? null : leadEditError(session, lead.assignedManagerId);
  if (denied) return { ok: false, error: lead.assignedManagerId === null ? denied : "Запись не найдена" };
  if (scope === false) return { ok: false, error: "Запись не найдена" };

  // Только запись этого чаттера (как при удалении, 0.19.10).
  const note = await prisma.comment.findFirst({
    where: { id, leadId, orderId: scope },
    select: { text: true, authorId: true, attachments: { select: { id: true, fileName: true, createdAt: true } } },
  });
  if (!note) return { ok: false, error: "Запись не найдена" };
  if (note.authorId !== session.userId && session.role !== "ADMIN") {
    return { ok: false, error: "Изменить можно только своё сообщение" };
  }

  if (typeof text !== "string") return { ok: false, error: "Пустой комментарий" };
  const clean = text.trim();
  if (clean.length > 5000) return { ok: false, error: "Комментарий длиннее 5000 символов" };

  // --- Файлы.
  const f = files && typeof files === "object" ? files : {};
  const remove = strIds(f.remove);
  const add = strIds(f.add);
  const rawReplace = f.replace ?? [];
  if (
    !remove ||
    !add ||
    !Array.isArray(rawReplace) ||
    !rawReplace.every((x) => x && typeof x === "object" && typeof x.from === "string" && typeof x.to === "string")
  ) {
    return { ok: false, error: "Некорректный запрос" };
  }
  const replace = rawReplace as { from: string; to: string }[];
  const own = new Map(note.attachments.map((a) => [a.id, a]));
  const froms = replace.map((x) => x.from);
  const incoming = [...add, ...replace.map((x) => x.to)];
  if (
    new Set([...remove, ...froms]).size !== remove.length + froms.length ||
    ![...remove, ...froms].every((x) => own.has(x))
  ) {
    return { ok: false, error: "Файл сообщения не найден — обновите страницу" };
  }
  if (new Set(incoming).size !== incoming.length || incoming.some((x) => own.has(x))) {
    return { ok: false, error: "Файл не найден — загрузите его заново" };
  }
  if (incoming.length > 0) {
    // Новые файлы — загружены этим пользователем к этому чаттеру и ещё не отправлены.
    const pending = await prisma.attachment.count({
      where: { id: { in: incoming }, leadId, orderId: scope, commentId: null, uploadedById: session.userId },
    });
    if (pending !== incoming.length) return { ok: false, error: "Файл не найден — загрузите его заново" };
  }
  const finalCount = note.attachments.length - remove.length + add.length;
  if (finalCount > MAX_ATTACHMENTS_PER_NOTE) {
    return { ok: false, error: `Не больше ${MAX_ATTACHMENTS_PER_NOTE} файлов в одной записи` };
  }
  if (!clean && finalCount === 0) return { ok: false, error: "Пустой комментарий" };

  const gone = [...remove, ...froms];
  if (clean !== note.text || gone.length > 0 || add.length > 0) {
    await prisma.$transaction(async (tx) => {
      await tx.comment.update({ where: { id }, data: { text: clean, editedAt: new Date() } });
      // Замена — новый файл встаёт на место старого (порядок файлов — по createdAt).
      for (const { from, to } of replace) {
        await tx.attachment.update({ where: { id: to }, data: { commentId: id, createdAt: own.get(from)!.createdAt } });
      }
      if (add.length > 0) {
        await tx.attachment.updateMany({ where: { id: { in: add } }, data: { commentId: id } });
      }
      if (gone.length > 0) await tx.attachment.deleteMany({ where: { id: { in: gone }, commentId: id } });
    });
    await removeAttachmentFiles(gone);
    await audit("изменено примечание", {
      leadId,
      orderId: scope,
      id,
      was: note.text.slice(0, 80),
      removed: gone.map((x) => own.get(x)!.fileName).join(", ").slice(0, 200) || null,
      added: incoming.length || null,
    });
    revalidatePath(`/leads/${leadId}`);
    if (scope) revalidatePath("/orders/[number]", "page");
  }
  const saved = await prisma.comment.findUniqueOrThrow({ where: { id }, include: NOTE_INCLUDE });
  return { ok: true, item: toNoteItem(saved) };
}

/**
 * Удаление записи чаттера: примечания (вместе с файлами) или записи истории.
 * Удалить можно любую запись — любому пользователю с доступом к лиду (0.12.2).
 */
export async function deleteFeedItem(
  leadId: string,
  kind: "note" | "event",
  id: string,
  orderId?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof leadId !== "string" || typeof id !== "string") {
    return { ok: false, error: "Запись не найдена" };
  }

  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { assignedManagerId: true },
  });
  if (!lead) return { ok: false, error: "Запись не найдена" };
  // Удалить можно любую запись ленты (свою, чужую, админа, событие) —
  // любому пользователю с доступом к лиду. Лид в отказе — только чтение
  // (кроме чаттера заявки у Admin, как в addComment).
  const scope = await orderScope(leadId, orderId);
  const denied = scope && session.role === "ADMIN" ? null : leadEditError(session, lead.assignedManagerId);
  if (denied) return { ok: false, error: lead.assignedManagerId === null ? denied : "Запись не найдена" };
  if (scope === false) return { ok: false, error: "Запись не найдена" };
  if (kind === "note") {
    const note = await prisma.comment.findFirst({
      // Только запись этого чаттера (0.19.10): из чаттера лида (scope = null)
      // нельзя удалить запись чаттера заявки, и наоборот.
      where: { id, leadId, orderId: scope },
      select: { text: true, attachments: { select: { id: true } } },
    });
    if (!note) return { ok: false, error: "Запись не найдена" };
    await prisma.comment.delete({ where: { id } });
    await removeAttachmentFiles(note.attachments.map((a) => a.id));
    await audit("удалено примечание", { leadId, orderId: scope, id, files: note.attachments.length || null, text: note.text?.slice(0, 80) });
  } else if (kind === "event") {
    const ev = await prisma.leadEvent.findFirst({
      where: { id, leadId, orderId: scope },
      select: { id: true },
    });
    if (!ev) return { ok: false, error: "Запись не найдена" };
    await prisma.leadEvent.delete({ where: { id } });
    await audit("удалена запись истории", { leadId, orderId: scope, id });
  } else {
    return { ok: false, error: "Запись не найдена" };
  }

  revalidatePath(`/leads/${leadId}`);
  if (scope) revalidatePath("/orders/[number]", "page");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Создание / редактирование / удаление лидов
// ---------------------------------------------------------------------------

export async function createLead(
  input: CreateLeadInput,
): Promise<{ ok: boolean; error?: string; lead?: LeadDTO }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const company = typeof input?.company === "string" ? input.company.trim() : "";
  const phone = typeof input?.phone === "string" ? input.phone.trim() : "";
  if (!company) return { ok: false, error: "Укажите название компании" };
  if (!phone) return { ok: false, error: "Укажите телефон" };
  const contactName =
    typeof input.contactName === "string" ? input.contactName.trim() || null : null;
  const tooLong = checkLengths({ company, contactName, phone });
  if (tooLong) return { ok: false, error: tooLong };
  const req = parseRequisites({ inn: input.inn ?? null, email: input.email ?? null });
  if (typeof req === "string") return { ok: false, error: req };
  // Пересечения (0.19.0): второй лид с тем же ИНН создать нельзя — даже Admin.
  if (req.inn) {
    const taken = await innTakenError(req.inn);
    if (taken) return { ok: false, error: taken };
  }

  // Ответственный менеджер
  let assignedManagerId = session.userId;
  if (session.role === "ADMIN") {
    if (!input.assignedManagerId) {
      return { ok: false, error: "Выберите ответственного менеджера" };
    }
    const err = await checkAssignableManager(input.assignedManagerId);
    if (err) return { ok: false, error: err };
    assignedManagerId = input.assignedManagerId;
  }

  const nextCallDate = parseNextCallDate(input.nextCallDate);
  if (typeof nextCallDate === "string") return { ok: false, error: nextCallDate };
  const priority = input.priority === undefined ? 0 : parsePriority(input.priority);
  if (priority === null) return { ok: false, error: "Некорректный приоритет" };

  // Этап — из воронки ответственного менеджера (по умолчанию первый).
  const stages = await ensureManagerStages(prisma, assignedManagerId);
  const stage = input.stageId ? stages.find((s) => s.id === input.stageId) : stages[0];
  if (!stage) return { ok: false, error: "Этап не найден у выбранного менеджера" };

  const position = await prisma.lead.count({ where: { stageId: stage.id } });
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";

  const created = await prisma.lead.create({
    data: {
      company,
      contactName,
      phone,
      phoneKey: storedPhoneKey(phone),
      inn: req.inn ?? null,
      email: req.email ?? null,
      stageId: stage.id,
      position,
      priority,
      nextCallDate,
      assignedManagerId,
      events: {
        create: { authorId: session.userId, text: `Лид создан (этап «${stage.name}»)` },
      },
      comments: comment
        ? { create: { authorId: session.userId, text: comment.slice(0, 5000) } }
        : undefined,
    },
    include: LEAD_INCLUDE,
  });

  revalidateLead();
  return { ok: true, lead: toLeadDTO(created) };
}

/**
 * Изменение лида: меняются только переданные поля (страница лида —
 * редактирование по одному полю, форма — несколько сразу).
 */
export async function updateLead(
  input: UpdateLeadInput,
): Promise<{ ok: boolean; error?: string; lead?: LeadDTO }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const existing = await prisma.lead.findUnique({
    where: { id: typeof input?.id === "string" ? input.id : "" },
    select: { id: true, assignedManagerId: true, stageId: true, ...LEAD_SNAPSHOT_SELECT },
  });
  if (!existing) return { ok: false, error: "Лид не найден" };
  const denied = leadEditError(session, existing.assignedManagerId);
  if (denied) return { ok: false, error: denied };
  const currentManagerId = existing.assignedManagerId as string;

  const data: {
    company?: string;
    contactName?: string | null;
    phone?: string;
    nextCallDate?: Date | null;
    priority?: number;
    stageId?: string;
    position?: number;
  } & Requisites = {};

  if (input.company !== undefined) {
    const company = typeof input.company === "string" ? input.company.trim() : "";
    if (!company) return { ok: false, error: "Укажите название компании" };
    data.company = company;
  }
  if (input.contactName !== undefined) {
    data.contactName = typeof input.contactName === "string" ? input.contactName.trim() || null : null;
  }
  if (input.phone !== undefined) {
    const phone = typeof input.phone === "string" ? input.phone.trim() : "";
    if (!phone) return { ok: false, error: "Укажите телефон" };
    data.phone = phone;
  }
  if (input.nextCallDate !== undefined) {
    const d = parseNextCallDate(input.nextCallDate);
    if (typeof d === "string") return { ok: false, error: d };
    data.nextCallDate = d;
  }
  const tooLong = checkLengths(data);
  if (tooLong) return { ok: false, error: tooLong };
  const req = parseRequisites(input);
  if (typeof req === "string") return { ok: false, error: req };
  Object.assign(data, req);
  // Пересечения (0.19.0): новый ИНН не должен быть у другого лида. Уже
  // сохранённый (дубли до 0.19.0) правке других полей не мешает.
  if (data.inn && data.inn !== existing.inn) {
    const taken = await innTakenError(data.inn, existing.id);
    if (taken) return { ok: false, error: taken };
  }
  if (input.priority !== undefined) {
    const p = parsePriority(input.priority);
    if (p === null) return { ok: false, error: "Некорректный приоритет" };
    data.priority = p;
  }

  // Передача другому менеджеру (любой пользователь с доступом к лиду —
  // админ или ответственный): этап и теги подбираются у нового менеджера.
  const newManagerId =
    typeof input.assignedManagerId === "string" &&
    input.assignedManagerId &&
    input.assignedManagerId !== currentManagerId
      ? input.assignedManagerId
      : null;
  if (newManagerId) {
    const err = await checkAssignableManager(newManagerId);
    if (err) return { ok: false, error: err };
  }
  const ownerId = newManagerId ?? currentManagerId;

  // Явная смена этапа — этап должен принадлежать (новому) ответственному.
  if (input.stageId !== undefined && input.stageId !== existing.stageId) {
    const stage = await prisma.stage.findUnique({
      where: { id: typeof input.stageId === "string" ? input.stageId : "" },
      select: { id: true, ownerId: true },
    });
    if (!stage || stage.ownerId !== ownerId) return { ok: false, error: "Некорректный этап" };
    data.stageId = stage.id;
    data.position = await prisma.lead.count({ where: { stageId: stage.id } });
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (newManagerId) {
      await transferLeads(tx, currentManagerId, newManagerId, [existing.id]);
    }
    const lead = await tx.lead.update({
      where: { id: existing.id },
      data: {
        ...data,
        // Ключ телефона для пересечений — вместе с телефоном (0.19.6).
        ...(data.phone !== undefined ? { phoneKey: storedPhoneKey(data.phone) } : {}),
        ...(newManagerId ? { assignedManagerId: newManagerId } : {}),
      },
      include: LEAD_INCLUDE,
    });
    // История: только смена этапа и ответственного (правки информации
    // о клиенте в чаттер не пишутся — см. src/lib/feed-fields.ts).
    const changes = diffLeads(toSnapshot(existing), toSnapshot(lead)).filter((c) => isFeedField(c.field));
    await logLeadEvent(tx, { leadId: lead.id, authorId: session.userId, changes });
    return lead;
  });

  revalidateLead(existing.id);
  return { ok: true, lead: toLeadDTO(updated) };
}

/**
 * Пересечения карточки (0.19.0) для окна «Создать лида» и страницы лида:
 * другие лиды с тем же ИНН (создать нельзя), телефоном или e-mail
 * (предупреждение). `exceptId` — сам лид. Проверить может любой вошедший:
 * видно то же, что в «Клиентах».
 */
export async function checkLeadOverlap(
  input: { inn?: string | null; phone?: string | null; email?: string | null },
  exceptId?: string | null,
): Promise<{ ok: true; overlaps: LeadOverlap[] } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (!input || typeof input !== "object") return { ok: false, error: "Некорректные данные" };
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : null);
  const overlaps = await findLeadOverlaps(
    session,
    { inn: str(input.inn), phone: str(input.phone), email: str(input.email) },
    typeof exceptId === "string" ? exceptId : null,
  );
  return { ok: true, overlaps };
}

export async function deleteLead(id: string): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const existing = await prisma.lead.findUnique({
    where: { id: typeof id === "string" ? id : "" },
    select: { company: true, inn: true, assignedManagerId: true, logoKey: true, _count: { select: { orders: true } } },
  });
  if (!existing) return { ok: false, error: "Лид не найден" };
  const denied = leadEditError(session, existing.assignedManagerId);
  if (denied) return { ok: false, error: denied };
  // Заявки — история работы с клиентом, их нельзя терять вместе с лидом.
  if (existing._count.orders > 0) {
    return {
      ok: false,
      error: `У лида есть заявки (${existing._count.orders}) — удалить нельзя. Сначала удалите заявки.`,
    };
  }

  const files = await prisma.attachment.findMany({ where: { leadId: id }, select: { id: true } });
  try {
    await prisma.lead.delete({ where: { id } });
  } catch (e) {
    // Пока подтверждали удаление, по лиду успели создать заявку.
    if (isForeignKeyViolation(e)) {
      return { ok: false, error: "У лида появилась заявка — удалить нельзя. Обновите страницу." };
    }
    throw e;
  }
  await removeAttachmentFiles(files.map((f) => f.id));
  await removeLogoFile(existing.logoKey);
  await audit("удалён лид", { id, company: existing.company, inn: existing.inn, files: files.length || null });
  revalidateLead();
  return { ok: true };
}

/** Смена этапа со страницы лида: лид ставится в конец новой колонки. */
export async function setLeadStage(
  id: string,
  stageId: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const existing = await prisma.lead.findUnique({
    where: { id: typeof id === "string" ? id : "" },
    select: { assignedManagerId: true, stageId: true, stage: { select: { name: true } } },
  });
  if (!existing) return { ok: false, error: "Лид не найден" };
  const denied = leadEditError(session, existing.assignedManagerId);
  if (denied) return { ok: false, error: denied };
  const stage = await prisma.stage.findUnique({
    where: { id: typeof stageId === "string" ? stageId : "" },
    select: { id: true, name: true, ownerId: true },
  });
  if (!stage || stage.ownerId !== existing.assignedManagerId) {
    return { ok: false, error: "Некорректный этап" };
  }
  if (existing.stageId === stage.id) return { ok: true };

  const position = await prisma.lead.count({ where: { stageId: stage.id } });
  await prisma.$transaction(async (tx) => {
    await tx.lead.update({ where: { id }, data: { stageId: stage.id, position } });
    await logStageChanges(tx, session.userId, [
      { leadId: id, from: existing.stage?.name ?? "—", to: stage.name },
    ]);
  });
  revalidateLead(id);
  return { ok: true };
}

/** Приоритет (звёзды) — с карточки на доске и со страницы лида. */
export async function setLeadPriority(
  id: string,
  priority: number,
): Promise<{ ok: boolean; error?: string }> {
  const res = await updateLead({ id, priority });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
