"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { LEAD_INCLUDE, toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import {
  LEAD_SNAPSHOT_SELECT,
  diffLeads,
  logLeadEvent,
  logStageChanges,
  stageLabel,
  toSnapshot,
} from "@/lib/lead-events";
import { NOTE_INCLUDE, toNoteItem } from "@/lib/lead-feed";
import { removeAttachmentFiles } from "@/lib/uploads";
import { MAX_ATTACHMENTS_PER_NOTE } from "@/lib/constants";
import type {
  CreateLeadInput,
  FeedItem,
  LeadDTO,
  LeadStage,
  UpdateLeadInput,
} from "@/lib/types";

function parseAmount(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return value;
}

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

/**
 * Сохраняет новый порядок карточек на канбан-доске.
 * Принимает список колонок с упорядоченными id лидов.
 * Позиция внутри колонки = индекс в массиве.
 */
export async function reorderLeads(
  columns: { stage: LeadStage; ids: string[] }[],
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const allIds = columns.flatMap((c) => c.ids);
  let stageById = new Map<string, string>();
  if (allIds.length > 0) {
    const owned = await prisma.lead.findMany({
      where: { id: { in: allIds } },
      select: { id: true, assignedManagerId: true, stage: true },
    });
    stageById = new Map(owned.map((l) => [l.id, l.stage as string]));
    const managerById = new Map(
      owned.map((l: { id: string; assignedManagerId: string }) => [
        l.id,
        l.assignedManagerId,
      ]),
    );

    if (session.role !== "ADMIN") {
      for (const id of allIds) {
        if (managerById.get(id) !== session.userId) {
          return { ok: false, error: "Нет доступа к одному из лидов" };
        }
      }
    }
  }

  await prisma.$transaction(
    columns.flatMap((col) =>
      col.ids.map((id, index) =>
        prisma.lead.update({
          where: { id },
          data: { stage: col.stage, position: index },
        }),
      ),
    ),
  );

  // История: смена этапа у перенесённых карточек.
  const moved = columns.flatMap((col) =>
    col.ids
      .filter((id) => stageById.has(id) && stageById.get(id) !== col.stage)
      .map((id) => ({ leadId: id, from: stageById.get(id) as string, to: col.stage })),
  );
  await logStageChanges(prisma, session.userId, moved);
  for (const m of moved) revalidatePath(`/leads/${m.leadId}`);

  return { ok: true };
}

/**
 * Добавляет примечание («Лог») в чаттер лида: текст и/или ранее загруженные
 * файлы (см. POST /api/leads/<id>/attachments).
 */
export async function addComment(
  leadId: string,
  text: string,
  attachmentIds: string[] = [],
): Promise<{ ok: boolean; error?: string; item?: FeedItem }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const lead = await prisma.lead.findUnique({
    where: { id: typeof leadId === "string" ? leadId : "" },
    select: { assignedManagerId: true },
  });
  if (!lead) return { ok: false, error: "Лид не найден" };

  if (session.role !== "ADMIN" && lead.assignedManagerId !== session.userId) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }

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
      where: { id: { in: ids }, leadId, commentId: null, uploadedById: session.userId },
    });
    if (pending !== ids.length) {
      return { ok: false, error: "Файл не найден — загрузите его заново" };
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { leadId, authorId: session.userId, text: clean },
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

// ---------------------------------------------------------------------------
// Создание / редактирование / удаление лидов
// ---------------------------------------------------------------------------

export async function createLead(
  input: CreateLeadInput,
): Promise<{ ok: boolean; error?: string; lead?: LeadDTO }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const company = input.company?.trim();
  const phone = input.phone?.trim();
  if (!company) return { ok: false, error: "Укажите название компании / ФИО" };
  if (!phone) return { ok: false, error: "Укажите телефон" };

  // Ответственный менеджер
  let assignedManagerId = session.userId;
  if (session.role === "ADMIN") {
    if (!input.assignedManagerId) {
      return { ok: false, error: "Выберите ответственного менеджера" };
    }
    const mgr = await prisma.user.findUnique({
      where: { id: input.assignedManagerId },
      select: { role: true, isActive: true },
    });
    if (!mgr || mgr.role !== "MANAGER") {
      return { ok: false, error: "Указанный пользователь не является менеджером" };
    }
    if (!mgr.isActive) {
      return { ok: false, error: "Менеджер отключён — выберите другого" };
    }
    assignedManagerId = input.assignedManagerId;
  }

  const nextCallDate = parseNextCallDate(input.nextCallDate);
  if (typeof nextCallDate === "string") return { ok: false, error: nextCallDate };

  const stage = (input.stage || "NEW") as LeadStage;
  const position = await prisma.lead.count({ where: { stage } });
  const comment = input.comment?.trim();

  const created = await prisma.lead.create({
    data: {
      company,
      contactName: input.contactName?.trim() || null,
      phone,
      dealAmount: parseAmount(input.dealAmount),
      stage,
      position,
      route: input.route?.trim() || null,
      cargoType: input.cargoType?.trim() || null,
      budget: input.budget?.trim() || null,
      nextCallDate,
      assignedManagerId,
      events: {
        create: {
          authorId: session.userId,
          text: `Лид создан (этап «${stageLabel(stage)}»)`,
        },
      },
      comments: comment
        ? { create: { authorId: session.userId, text: comment } }
        : undefined,
    },
    include: LEAD_INCLUDE,
  });

  revalidatePath("/leads");
  return { ok: true, lead: toLeadDTO(created as unknown as LeadWithRelations) };
}

export async function updateLead(
  input: UpdateLeadInput,
): Promise<{ ok: boolean; error?: string; lead?: LeadDTO }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const existing = await prisma.lead.findUnique({
    where: { id: input.id },
    select: {
      id: true,
      assignedManagerId: true,
      position: true,
      ...LEAD_SNAPSHOT_SELECT,
    },
  });
  if (!existing) return { ok: false, error: "Лид не найден" };
  if (session.role !== "ADMIN" && existing.assignedManagerId !== session.userId) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }

  const company = input.company?.trim();
  const phone = input.phone?.trim();
  if (!company) return { ok: false, error: "Укажите название компании / ФИО" };
  if (!phone) return { ok: false, error: "Укажите телефон" };

  // Назначение менеджера (только Admin)
  let assignedManagerId = existing.assignedManagerId;
  if (
    session.role === "ADMIN" &&
    input.assignedManagerId &&
    input.assignedManagerId !== existing.assignedManagerId
  ) {
    const mgr = await prisma.user.findUnique({
      where: { id: input.assignedManagerId },
      select: { role: true, isActive: true },
    });
    if (!mgr || mgr.role !== "MANAGER") {
      return { ok: false, error: "Указанный пользователь не является менеджером" };
    }
    if (!mgr.isActive) {
      return { ok: false, error: "Менеджер отключён — выберите другого" };
    }
    assignedManagerId = input.assignedManagerId;
  }

  const nextCallDate = parseNextCallDate(input.nextCallDate);
  if (typeof nextCallDate === "string") return { ok: false, error: nextCallDate };

  const stage = (input.stage || existing.stage) as LeadStage;
  if (!STAGE_VALUES.includes(stage)) return { ok: false, error: "Некорректный этап" };
  let position = existing.position;
  if (stage !== existing.stage) {
    position = await prisma.lead.count({ where: { stage } });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.update({
      where: { id: input.id },
      data: {
        company,
        contactName: input.contactName?.trim() || null,
        phone,
        dealAmount: parseAmount(input.dealAmount),
        stage,
        position,
        route: input.route?.trim() || null,
        cargoType: input.cargoType?.trim() || null,
        budget: input.budget?.trim() || null,
        nextCallDate,
        assignedManagerId,
      },
      include: LEAD_INCLUDE,
    });
    // История: какие поля изменились.
    const changes = diffLeads(toSnapshot(existing), toSnapshot(lead));
    await logLeadEvent(tx, { leadId: lead.id, authorId: session.userId, changes });
    return lead;
  });

  revalidatePath("/leads");
  revalidatePath(`/leads/${input.id}`);
  return { ok: true, lead: toLeadDTO(updated as unknown as LeadWithRelations) };
}

export async function deleteLead(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const existing = await prisma.lead.findUnique({
    where: { id },
    select: { assignedManagerId: true, _count: { select: { orders: true } } },
  });
  if (!existing) return { ok: false, error: "Лид не найден" };
  if (session.role !== "ADMIN" && existing.assignedManagerId !== session.userId) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }
  // Заявки — история работы с клиентом, их нельзя терять вместе с лидом.
  if (existing._count.orders > 0) {
    return {
      ok: false,
      error: `У лида есть заявки (${existing._count.orders}) — удалить нельзя. Сначала удалите заявки.`,
    };
  }

  const files = await prisma.attachment.findMany({ where: { leadId: id }, select: { id: true } });
  await prisma.lead.delete({ where: { id } });
  await removeAttachmentFiles(files.map((f) => f.id));
  revalidatePath("/leads");
  return { ok: true };
}

const STAGE_VALUES: LeadStage[] = ["NEW", "CALLBACK", "LPR", "POTENTIAL", "LEFT", "WAITING"];

/** Смена этапа со страницы лида: лид ставится в конец новой колонки. */
export async function setLeadStage(
  id: string,
  stage: LeadStage,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (!STAGE_VALUES.includes(stage)) return { ok: false, error: "Некорректный этап" };

  const existing = await prisma.lead.findUnique({
    where: { id },
    select: { assignedManagerId: true, stage: true },
  });
  if (!existing) return { ok: false, error: "Лид не найден" };
  if (session.role !== "ADMIN" && existing.assignedManagerId !== session.userId) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }
  if (existing.stage === stage) return { ok: true };

  const position = await prisma.lead.count({ where: { stage } });
  await prisma.$transaction(async (tx) => {
    await tx.lead.update({ where: { id }, data: { stage, position } });
    await logStageChanges(tx, session.userId, [{ leadId: id, from: existing.stage, to: stage }]);
  });
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/clients");
  return { ok: true };
}
