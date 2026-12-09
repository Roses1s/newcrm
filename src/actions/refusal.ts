"use server";

// Отказ / «Проигрыш» (0.19.1).
// • «В отказ» — ответственный или Admin: причина из списка (+ комментарий;
//   у причины «Другое» он обязателен). Лид остаётся без менеджера и этапа,
//   дата звонка снимается: его нет на канбане и в «Звонках». В чаттер —
//   «Отказ: <причина>».
// • «Взять себе» — любой менеджер: лид в его первом этапе, теги переносятся
//   в его набор (как при передаче). Admin вместо этого назначает лид любому
//   активному менеджеру.
// • Причины отказа ведёт Admin: добавить, переименовать, «нужен
//   комментарий», удалить (последнюю — нельзя).

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { logLeadEvent } from "@/lib/lead-events";
import { isNotFound, isUniqueViolation } from "@/lib/prisma-errors";
import { ensureManagerStages } from "@/lib/stages";
import { transferLeadTags } from "../../prisma/stages-core";
import { REFUSAL_LIMITS, getRefusalReasons, leadEditError } from "@/lib/refusal";
import type { RefusalReasonDTO } from "@/lib/types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function revalidateRefusal(leadId?: string) {
  revalidatePath("/leads");
  revalidatePath("/clients");
  revalidatePath("/calls");
  revalidatePath("/orders");
  revalidatePath("/analytics");
  if (leadId) revalidatePath(`/leads/${leadId}`);
}

/** Причины отказа (для окна «В отказ» и настроек). */
export async function listRefusalReasons(): Promise<Result<{ reasons: RefusalReasonDTO[] }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  return { ok: true, reasons: await getRefusalReasons() };
}

/** Лид — в отказ. */
export async function refuseLead(
  leadId: string,
  reasonId: string,
  comment?: string | null,
): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const lead = await prisma.lead.findUnique({
    where: { id: typeof leadId === "string" ? leadId : "" },
    select: { id: true, assignedManagerId: true, refusedAt: true },
  });
  if (!lead) return { ok: false, error: "Лид не найден" };
  if (lead.refusedAt || lead.assignedManagerId === null) return { ok: false, error: "Лид уже в отказе" };
  const denied = leadEditError(session, lead.assignedManagerId);
  if (denied) return { ok: false, error: denied };

  const reason = await prisma.refusalReason.findUnique({
    where: { id: typeof reasonId === "string" ? reasonId : "" },
    select: { name: true, requireComment: true },
  });
  if (!reason) return { ok: false, error: "Выберите причину отказа" };
  const text = typeof comment === "string" ? comment.trim().replace(/[ \t]+/g, " ") : "";
  if (reason.requireComment && !text) return { ok: false, error: `Причина «${reason.name}» — напишите комментарий` };
  if (text.length > REFUSAL_LIMITS.comment) {
    return { ok: false, error: `Комментарий — не длиннее ${REFUSAL_LIMITS.comment} символов` };
  }

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        assignedManagerId: null,
        stageId: null,
        position: 0,
        nextCallDate: null,
        refusalReason: reason.name,
        refusalComment: text || null,
        refusedByName: session.name,
        refusedAt: new Date(),
      },
    });
    await logLeadEvent(tx, {
      leadId: lead.id,
      authorId: session.userId,
      text: `Отказ: ${reason.name}${text ? ` — «${text}»` : ""}`,
    });
  });
  revalidateRefusal(lead.id);
  return { ok: true };
}

/**
 * Взять лид из отказа: менеджер — себе; Admin — назначает менеджеру
 * `managerId`. Лид встаёт в первый этап нового ответственного (в конец
 * колонки), теги переносятся в его набор.
 */
export async function takeLead(leadId: string, managerId?: string | null): Promise<Result<{ managerName: string }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const lead = await prisma.lead.findUnique({
    where: { id: typeof leadId === "string" ? leadId : "" },
    select: { id: true, assignedManagerId: true },
  });
  if (!lead) return { ok: false, error: "Лид не найден" };
  if (lead.assignedManagerId !== null) return { ok: false, error: "Лид уже не в отказе — обновите страницу" };

  let targetId = session.userId;
  if (session.role === "ADMIN") {
    if (typeof managerId !== "string" || !managerId) return { ok: false, error: "Выберите менеджера" };
    targetId = managerId;
  }
  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, name: true, role: true, isActive: true },
  });
  if (!target || target.role !== "MANAGER") return { ok: false, error: "Указанный пользователь не является менеджером" };
  if (!target.isActive) return { ok: false, error: "Менеджер отключён — выберите другого" };

  const stages = await ensureManagerStages(prisma, target.id);
  const first = stages[0];
  if (!first) return { ok: false, error: "У менеджера нет этапов" };

  const taken = await prisma.$transaction(async (tx) => {
    const position = await tx.lead.count({ where: { stageId: first.id } });
    // Условие assignedManagerId = null — два «Взять себе» одновременно:
    // лид достаётся первому.
    const res = await tx.lead.updateMany({
      where: { id: lead.id, assignedManagerId: null },
      data: {
        assignedManagerId: target.id,
        stageId: first.id,
        position,
        refusalReason: null,
        refusalComment: null,
        refusedByName: null,
        refusedAt: null,
      },
    });
    if (res.count === 0) return false;
    await transferLeadTags(tx, target.id, [lead.id]);
    await logLeadEvent(tx, {
      leadId: lead.id,
      authorId: session.userId,
      text:
        target.id === session.userId
          ? `Взят из отказа (этап «${first.name}»)`
          : `Из отказа назначен менеджеру ${target.name} (этап «${first.name}»)`,
    });
    return true;
  });
  if (!taken) return { ok: false, error: "Лид уже взяли — обновите страницу" };
  revalidateRefusal(lead.id);
  return { ok: true, managerName: target.name };
}

// ---------------------------------------------------------------------------
// Причины отказа (только Admin)
// ---------------------------------------------------------------------------

async function requireAdmin(): Promise<string | null> {
  const session = await getSession();
  if (!session) return "Не авторизован";
  if (session.role !== "ADMIN") return "Только для администратора";
  return null;
}

function cleanReasonName(raw: unknown): string | { error: string } {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!name) return { error: "Введите причину" };
  if (name.length > REFUSAL_LIMITS.reason) return { error: `Причина — не длиннее ${REFUSAL_LIMITS.reason} символов` };
  return name;
}

async function sameNameExists(name: string, exceptId?: string): Promise<boolean> {
  const all = await prisma.refusalReason.findMany({ select: { id: true, name: true } });
  const key = name.toLocaleLowerCase("ru");
  return all.some((r) => r.id !== exceptId && r.name.toLocaleLowerCase("ru") === key);
}

export async function createRefusalReason(input: {
  name: string;
  requireComment?: boolean;
}): Promise<Result<{ reasons: RefusalReasonDTO[] }>> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, error: denied };
  const name = cleanReasonName(input?.name);
  if (typeof name !== "string") return { ok: false, error: name.error };
  await getRefusalReasons(); // начальный список — до первой своей причины
  if (await sameNameExists(name)) return { ok: false, error: `Причина «${name}» уже есть` };
  const max = await prisma.refusalReason.aggregate({ _max: { position: true } });
  try {
    await prisma.refusalReason.create({
      data: { name, requireComment: input.requireComment === true, position: (max._max.position ?? -1) + 1 },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `Причина «${name}» уже есть` };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true, reasons: await getRefusalReasons() };
}

export async function updateRefusalReason(
  id: string,
  input: { name?: string; requireComment?: boolean },
): Promise<Result<{ reasons: RefusalReasonDTO[] }>> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, error: denied };
  if (typeof id !== "string" || !id) return { ok: false, error: "Причина не найдена" };
  const data: { name?: string; requireComment?: boolean } = {};
  if (input?.name !== undefined) {
    const name = cleanReasonName(input.name);
    if (typeof name !== "string") return { ok: false, error: name.error };
    if (await sameNameExists(name, id)) return { ok: false, error: `Причина «${name}» уже есть` };
    data.name = name;
  }
  if (typeof input?.requireComment === "boolean") data.requireComment = input.requireComment;
  try {
    // Лиды, уже отправленные в отказ, хранят причину текстом — не меняются.
    await prisma.refusalReason.update({ where: { id }, data });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: "Причина не найдена — обновите страницу" };
    if (isUniqueViolation(e)) return { ok: false, error: "Такая причина уже есть" };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true, reasons: await getRefusalReasons() };
}

export async function deleteRefusalReason(id: string): Promise<Result<{ reasons: RefusalReasonDTO[] }>> {
  const denied = await requireAdmin();
  if (denied) return { ok: false, error: denied };
  if (typeof id !== "string" || !id) return { ok: false, error: "Причина не найдена" };
  if ((await prisma.refusalReason.count()) <= 1) {
    return { ok: false, error: "Должна остаться хотя бы одна причина" };
  }
  try {
    const gone = await prisma.refusalReason.delete({ where: { id }, select: { name: true } });
    await audit("удалена причина отказа", { id, name: gone.name });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: "Причина не найдена — обновите страницу" };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true, reasons: await getRefusalReasons() };
}
