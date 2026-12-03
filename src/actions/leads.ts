"use server";

import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import type { CommentDTO, LeadStage } from "@/lib/types";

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

  const clean = text.trim();
  if (!clean) return { ok: false, error: "Пустой комментарий" };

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
      author: created.author,
    },
  };
}
