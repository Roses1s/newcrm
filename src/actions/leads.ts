"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { LEAD_INCLUDE, authorOrDeleted, toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import type {
  CommentDTO,
  CreateLeadInput,
  LeadDTO,
  LeadStage,
  UpdateLeadInput,
} from "@/lib/types";

function parseAmount(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return value;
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
  if (allIds.length > 0) {
    const owned = await prisma.lead.findMany({
      where: { id: { in: allIds } },
      select: { id: true, assignedManagerId: true },
    });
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

  return { ok: true };
}

/** Добавляет комментарий (запись в «Chatter») к лиду. */
export async function addComment(
  leadId: string,
  text: string,
): Promise<{ ok: boolean; error?: string; comment?: CommentDTO }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { assignedManagerId: true },
  });
  if (!lead) return { ok: false, error: "Лид не найден" };

  if (session.role !== "ADMIN" && lead.assignedManagerId !== session.userId) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }

  const clean = typeof text === "string" ? text.trim() : "";
  if (!clean) return { ok: false, error: "Пустой комментарий" };
  if (clean.length > 5000) return { ok: false, error: "Комментарий длиннее 5000 символов" };

  const created = await prisma.comment.create({
    data: { leadId, authorId: session.userId, text: clean },
    include: { author: { select: { id: true, name: true } } },
  });

  return {
    ok: true,
    comment: {
      id: created.id,
      text: created.text,
      createdAt: created.createdAt.toISOString(),
      author: authorOrDeleted(created.author, created.authorName),
    },
  };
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
      assignedManagerId,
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
    select: { id: true, assignedManagerId: true, stage: true, position: true },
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

  const stage = (input.stage || existing.stage) as LeadStage;
  let position = existing.position;
  if (stage !== existing.stage) {
    position = await prisma.lead.count({ where: { stage } });
  }

  const updated = await prisma.lead.update({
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
      assignedManagerId,
    },
    include: LEAD_INCLUDE,
  });

  revalidatePath("/leads");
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

  await prisma.lead.delete({ where: { id } });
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
  await prisma.lead.update({ where: { id }, data: { stage, position } });
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/clients");
  return { ok: true };
}
