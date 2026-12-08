// Данные «Звонков» (0.17.0) на сервере: лиды с датой следующего звонка и
// счётчик в боковом меню. Права — как у доски: менеджер — свои лиды, Admin —
// все (или выбранного менеджера).
import "server-only";
import { prisma } from "@/lib/db";
import { leadLogoUrl } from "@/lib/mappers";
import { todayKey } from "@/lib/utils";
import type { CallRow } from "@/lib/types";

/** Лиды с запланированным звонком — по дате, затем по приоритету и названию. */
export async function getCalls(managerId: string | null): Promise<CallRow[]> {
  const leads = await prisma.lead.findMany({
    where: { nextCallDate: { not: null }, ...(managerId ? { assignedManagerId: managerId } : {}) },
    select: {
      id: true,
      company: true,
      contactName: true,
      phone: true,
      priority: true,
      nextCallDate: true,
      logoKey: true,
      stage: { select: { id: true, name: true, color: true } },
      assignedManager: { select: { id: true, name: true } },
    },
    orderBy: [{ nextCallDate: "asc" }, { priority: "desc" }, { company: "asc" }],
  });
  return leads.map((l) => ({
    id: l.id,
    company: l.company,
    contactName: l.contactName,
    phone: l.phone,
    priority: l.priority,
    nextCallDate: (l.nextCallDate as Date).toISOString().slice(0, 10),
    stage: l.stage,
    logoUrl: leadLogoUrl(l.id, l.logoKey),
    manager: l.assignedManager,
  }));
}

/**
 * Счётчик в меню: звонки на сегодня и просроченные (дата ≤ сегодня по МСК).
 * Менеджер — свои, Admin — все.
 */
export async function countDueCalls(user: { id: string; role: string }): Promise<number> {
  const today = new Date(`${todayKey()}T00:00:00.000Z`);
  return prisma.lead.count({
    where: {
      nextCallDate: { not: null, lte: today },
      ...(user.role === "ADMIN" ? {} : { assignedManagerId: user.id }),
    },
  });
}
