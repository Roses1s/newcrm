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
    // Лиды в отказе (0.19.1) без менеджера и даты звонка — сюда не попадают.
    where: { nextCallDate: { not: null }, assignedManagerId: managerId ?? { not: null } },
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
  return leads.flatMap((l) => (!l.stage || !l.assignedManager ? [] : [{
    id: l.id,
    company: l.company,
    contactName: l.contactName,
    phone: l.phone,
    priority: l.priority,
    nextCallDate: (l.nextCallDate as Date).toISOString().slice(0, 10),
    stage: l.stage,
    logoUrl: leadLogoUrl(l.id, l.logoKey),
    manager: l.assignedManager,
  }]));
}

/**
 * Счётчик в меню: звонки на сегодня и просроченные (дата ≤ сегодня по времени CRM).
 * Менеджер — свои, Admin — все.
 */
export async function countDueCalls(user: { id: string; role: string }): Promise<number> {
  const today = new Date(`${todayKey()}T00:00:00.000Z`);
  return prisma.lead.count({
    where: {
      nextCallDate: { not: null, lte: today },
      assignedManagerId: user.role === "ADMIN" ? { not: null } : user.id,
    },
  });
}
