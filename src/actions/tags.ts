"use server";

// Теги лидов. У каждого менеджера свой набор тегов (как этапы):
// теги лида всегда из набора его ответственного. Менять теги лида может
// ответственный и администратор; тег, созданный администратором на лиде,
// попадает в набор ответственного менеджера.

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSession, type SessionPayload } from "@/lib/auth";
import { MAX_TAG_NAME, MAX_TAGS_PER_OWNER } from "@/lib/constants";
import { logLeadEvent } from "@/lib/lead-events";
import { isNotFound, isUniqueViolation } from "@/lib/prisma-errors";
import { STAGE_COLOR_KEYS, normTagName } from "../../prisma/stages-core";
import type { TagDTO } from "@/lib/types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Db = Prisma.TransactionClient | typeof prisma;

const TAG_SELECT = { id: true, name: true, color: true } as const;

function canAccess(session: SessionPayload, ownerId: string): boolean {
  return session.role === "ADMIN" || ownerId === session.userId;
}

function revalidate(leadId?: string) {
  revalidatePath("/leads");
  if (leadId) revalidatePath(`/leads/${leadId}`);
}

/** Лид, теги которого текущий пользователь вправе менять. */
async function loadLead(session: SessionPayload, leadId: unknown) {
  if (typeof leadId !== "string" || !leadId) return null;
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { id: true, assignedManagerId: true },
  });
  if (!lead || !canAccess(session, lead.assignedManagerId)) return null;
  return lead;
}

async function leadTags(db: Db, leadId: string): Promise<TagDTO[]> {
  const rows = await db.leadTag.findMany({
    where: { leadId },
    orderBy: { createdAt: "asc" },
    select: { tag: { select: TAG_SELECT } },
  });
  return rows.map((r) => r.tag);
}

function names(tags: TagDTO[]): string | null {
  return tags.length ? tags.map((t) => t.name).join(", ") : null;
}

/** История: «Опт → Опт, Срочно (Теги)». */
async function logTags(db: Db, leadId: string, authorId: string, before: TagDTO[], after: TagDTO[]) {
  const from = names(before);
  const to = names(after);
  if (from === to) return;
  await logLeadEvent(db, { leadId, authorId, changes: [{ field: "Теги", from, to }] });
}

function cleanName(raw: unknown): string | { error: string } {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!name) return { error: "Введите название тега" };
  if (name.length > MAX_TAG_NAME) return { error: `Название тега — не длиннее ${MAX_TAG_NAME} символов` };
  return name;
}

function isColor(c: unknown): c is string {
  return typeof c === "string" && (STAGE_COLOR_KEYS as readonly string[]).includes(c);
}

/** Поставить или снять тег на лиде. */
export async function toggleLeadTag(
  leadId: string,
  tagId: string,
  on: boolean,
): Promise<Result<{ tags: TagDTO[] }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const lead = await loadLead(session, leadId);
  if (!lead) return { ok: false, error: "Нет доступа к этому лиду" };

  const tag = await prisma.tag.findUnique({
    where: { id: typeof tagId === "string" ? tagId : "" },
    select: { id: true, ownerId: true },
  });
  if (!tag || tag.ownerId !== lead.assignedManagerId) {
    return { ok: false, error: "Тег не найден — обновите страницу" };
  }

  const tags = await prisma.$transaction(async (tx) => {
    const before = await leadTags(tx, lead.id);
    if (on) {
      await tx.leadTag.createMany({ data: [{ leadId: lead.id, tagId: tag.id }], skipDuplicates: true });
    } else {
      await tx.leadTag.deleteMany({ where: { leadId: lead.id, tagId: tag.id } });
    }
    const after = await leadTags(tx, lead.id);
    await logTags(tx, lead.id, session.userId, before, after);
    return after;
  });
  revalidate(lead.id);
  return { ok: true, tags };
}

/** Новый тег в наборе ответственного менеджера — и сразу на лид. */
export async function createLeadTag(input: {
  leadId: string;
  name: string;
  color?: string;
}): Promise<Result<{ tag: TagDTO; tags: TagDTO[] }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const lead = await loadLead(session, input?.leadId);
  if (!lead) return { ok: false, error: "Нет доступа к этому лиду" };

  const name = cleanName(input.name);
  if (typeof name !== "string") return { ok: false, error: name.error };
  const color = isColor(input.color) ? input.color : "slate";
  const ownerId = lead.assignedManagerId;

  const own = await prisma.tag.findMany({ where: { ownerId }, select: { id: true, name: true } });
  if (own.some((t) => normTagName(t.name) === normTagName(name))) {
    return { ok: false, error: `Тег «${name}» уже есть — выберите его в списке` };
  }
  if (own.length >= MAX_TAGS_PER_OWNER) {
    return { ok: false, error: `Не больше ${MAX_TAGS_PER_OWNER} тегов — удалите ненужные` };
  }

  try {
    const res = await prisma.$transaction(async (tx) => {
      const before = await leadTags(tx, lead.id);
      const tag = await tx.tag.create({ data: { ownerId, name, color }, select: TAG_SELECT });
      await tx.leadTag.create({ data: { leadId: lead.id, tagId: tag.id } });
      const after = await leadTags(tx, lead.id);
      await logTags(tx, lead.id, session.userId, before, after);
      return { tag, tags: after };
    });
    revalidate(lead.id);
    return { ok: true, ...res };
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `Тег «${name}» уже есть — обновите страницу` };
    throw e;
  }
}

/** Удалить тег из набора: снимается со всех лидов владельца. */
export async function deleteTag(tagId: string): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const tag = await prisma.tag.findUnique({
    where: { id: typeof tagId === "string" ? tagId : "" },
    select: { id: true, ownerId: true },
  });
  if (!tag || !canAccess(session, tag.ownerId)) return { ok: false, error: "Тег не найден" };
  try {
    await prisma.tag.delete({ where: { id: tag.id } });
  } catch (e) {
    // Уже удалён параллельно — результат тот же.
    if (!isNotFound(e)) throw e;
  }
  revalidatePath("/leads", "layout");
  return { ok: true };
}
