"use server";

// Этапы воронки: у каждого менеджера свой набор колонок.
// Менеджер управляет своими этапами, администратор — этапами доски
// менеджера, которую он открыл.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession, type SessionPayload } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { MAX_STAGE_NAME } from "@/lib/constants";
import { logStageChanges } from "@/lib/lead-events";
import { isForeignKeyViolation, isUniqueViolation } from "@/lib/prisma-errors";
import { ensureManagerStages, normStageName } from "@/lib/stages";
import { STAGE_COLOR_KEYS } from "../../prisma/stages-core";
import type { StageDTO } from "@/lib/types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const MAX_STAGES = 30;

/** В удаляемом этапе оказались лиды, а этап для переноса не выбран. */
class StageNotEmpty extends Error {}

/** Чьи этапы меняем: менеджер — свои; админ — указанного менеджера. */
async function resolveOwner(
  session: SessionPayload,
  managerId: unknown,
): Promise<string | { error: string }> {
  if (session.role !== "ADMIN") return session.userId;
  if (typeof managerId !== "string" || !managerId) {
    return { error: "Откройте доску менеджера, чтобы изменить его этапы" };
  }
  const user = await prisma.user.findUnique({ where: { id: managerId }, select: { role: true } });
  if (!user || user.role !== "MANAGER") return { error: "Менеджер не найден" };
  return managerId;
}

/** Этап, который текущий пользователь вправе менять. */
async function loadOwnStage(session: SessionPayload, stageId: unknown) {
  if (typeof stageId !== "string") return null;
  const stage = await prisma.stage.findUnique({
    where: { id: stageId },
    select: { id: true, name: true, color: true, position: true, ownerId: true },
  });
  if (!stage) return null;
  if (session.role !== "ADMIN" && stage.ownerId !== session.userId) return null;
  return stage;
}

function cleanName(raw: unknown): string | { error: string } {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!name) return { error: "Введите название этапа" };
  if (name.length > MAX_STAGE_NAME) {
    return { error: `Название этапа — не длиннее ${MAX_STAGE_NAME} символов` };
  }
  return name;
}

async function nameTaken(ownerId: string, name: string, exceptId?: string): Promise<boolean> {
  const stages = await prisma.stage.findMany({ where: { ownerId }, select: { id: true, name: true } });
  const key = normStageName(name);
  return stages.some((s) => s.id !== exceptId && normStageName(s.name) === key);
}

function isColor(c: unknown): c is string {
  return typeof c === "string" && (STAGE_COLOR_KEYS as readonly string[]).includes(c);
}

function revalidateBoards() {
  revalidatePath("/leads");
  revalidatePath("/clients");
}

/** Новый этап — в конец доски. */
export async function createStage(input: {
  managerId?: string;
  name: string;
  color?: string;
}): Promise<Result<{ stage: StageDTO }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const ownerId = await resolveOwner(session, input?.managerId);
  if (typeof ownerId !== "string") return { ok: false, error: ownerId.error };

  const name = cleanName(input?.name);
  if (typeof name !== "string") return { ok: false, error: name.error };

  const stages = await ensureManagerStages(prisma, ownerId);
  if (stages.length >= MAX_STAGES) return { ok: false, error: `Не больше ${MAX_STAGES} этапов` };
  if (await nameTaken(ownerId, name)) return { ok: false, error: `Этап «${name}» уже есть` };

  const color = isColor(input?.color)
    ? input.color
    : STAGE_COLOR_KEYS[stages.length % STAGE_COLOR_KEYS.length];
  const position = stages.length ? Math.max(...stages.map((s) => s.position)) + 1 : 0;
  let stage: StageDTO;
  try {
    stage = await prisma.stage.create({
      data: { ownerId, name, color, position },
      select: { id: true, name: true, color: true, position: true, ownerId: true },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `Этап «${name}» уже есть` };
    throw e;
  }
  revalidateBoards();
  return { ok: true, stage };
}

/** Переименование этапа (в истории лидов этого этапа появляется запись). */
export async function renameStage(stageId: string, rawName: string): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const stage = await loadOwnStage(session, stageId);
  if (!stage) return { ok: false, error: "Этап не найден" };

  const name = cleanName(rawName);
  if (typeof name !== "string") return { ok: false, error: name.error };
  if (name === stage.name) return { ok: true };
  if (await nameTaken(stage.ownerId, name, stage.id)) {
    return { ok: false, error: `Этап «${name}» уже есть` };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.stage.update({ where: { id: stage.id }, data: { name } });
      const leads = await tx.lead.findMany({ where: { stageId: stage.id }, select: { id: true } });
      if (leads.length) {
        await tx.leadEvent.createMany({
          data: leads.map((l) => ({
            leadId: l.id,
            authorId: session.userId,
            text: `Этап «${stage.name}» переименован в «${name}»`,
          })),
        });
      }
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `Этап «${name}» уже есть` };
    throw e;
  }
  revalidateBoards();
  return { ok: true };
}

/** Цвет этапа. */
export async function setStageColor(stageId: string, color: string): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const stage = await loadOwnStage(session, stageId);
  if (!stage) return { ok: false, error: "Этап не найден" };
  if (!isColor(color)) return { ok: false, error: "Некорректный цвет" };
  await prisma.stage.update({ where: { id: stage.id }, data: { color } });
  revalidateBoards();
  return { ok: true };
}

/** Новый порядок колонок: передаются все этапы доски по порядку. */
export async function reorderStages(input: { managerId?: string; ids: string[] }): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const ownerId = await resolveOwner(session, input?.managerId);
  if (typeof ownerId !== "string") return { ok: false, error: ownerId.error };

  const ids = Array.isArray(input?.ids) ? input.ids : [];
  const stages = await prisma.stage.findMany({ where: { ownerId }, select: { id: true } });
  const own = new Set(stages.map((s) => s.id));
  if (
    ids.length !== own.size ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => typeof id !== "string" || !own.has(id))
  ) {
    return { ok: false, error: "Список этапов устарел — обновите страницу" };
  }
  await prisma.$transaction(
    ids.map((id, position) => prisma.stage.update({ where: { id }, data: { position } })),
  );
  revalidateBoards();
  return { ok: true };
}

/**
 * Удаление этапа. Если в нём есть лиды — они переносятся в конец этапа
 * `targetStageId` (того же менеджера), в истории лидов — смена этапа.
 */
export async function deleteStage(stageId: string, targetStageId?: string | null): Promise<Result<{ moved: number }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const stage = await loadOwnStage(session, stageId);
  if (!stage) return { ok: false, error: "Этап не найден" };

  const count = await prisma.stage.count({ where: { ownerId: stage.ownerId } });
  if (count <= 1) return { ok: false, error: "Нельзя удалить последний этап" };

  const leads = await prisma.lead.findMany({
    where: { stageId: stage.id },
    select: { id: true },
    orderBy: { position: "asc" },
  });

  let target: { id: string; name: string } | null = null;
  if (leads.length) {
    if (typeof targetStageId !== "string" || !targetStageId || targetStageId === stage.id) {
      return { ok: false, error: "Выберите этап, в который перенести лиды" };
    }
    const t = await prisma.stage.findUnique({
      where: { id: targetStageId },
      select: { id: true, name: true, ownerId: true },
    });
    if (!t || t.ownerId !== stage.ownerId) return { ok: false, error: "Этап для переноса не найден" };
    target = t;
  }

  let moved: { id: string }[] = [];
  try {
    moved = await prisma.$transaction(async (tx) => {
      // Список перечитываем внутри транзакции: лид могли добавить в этап
      // уже после открытия диалога.
      const inStage = await tx.lead.findMany({
        where: { stageId: stage.id },
        select: { id: true },
        orderBy: { position: "asc" },
      });
      if (inStage.length && !target) throw new StageNotEmpty();
      if (target && inStage.length) {
        const base = await tx.lead.count({ where: { stageId: target.id } });
        for (let i = 0; i < inStage.length; i++) {
          await tx.lead.update({
            where: { id: inStage[i].id },
            data: { stageId: target.id, position: base + i },
          });
        }
        await logStageChanges(
          tx,
          session.userId,
          inStage.map((l) => ({ leadId: l.id, from: `${stage.name} (удалён)`, to: target!.name })),
        );
      }
      await tx.stage.delete({ where: { id: stage.id } });
      // Сжимаем позиции оставшихся колонок.
      const rest = await tx.stage.findMany({
        where: { ownerId: stage.ownerId },
        orderBy: { position: "asc" },
        select: { id: true },
      });
      for (let i = 0; i < rest.length; i++) {
        await tx.stage.update({ where: { id: rest[i].id }, data: { position: i } });
      }
      return inStage;
    });
  } catch (e) {
    if (e instanceof StageNotEmpty || isForeignKeyViolation(e)) {
      return { ok: false, error: "В этапе появились лиды — обновите страницу и выберите, куда их перенести" };
    }
    throw e;
  }

  await audit("удалён этап", { id: stage.id, name: stage.name, ownerId: stage.ownerId, movedTo: target?.name, leads: moved.length || null });
  revalidateBoards();
  for (const l of moved) revalidatePath(`/leads/${l.id}`);
  return { ok: true, moved: moved.length };
}
