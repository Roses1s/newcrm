// План менеджера по марже (0.19.2): чтение планов и факта за месяц.
// Факт — маржа заявок месяца (по «Дате заявки», МСК) по правилу реестра, за
// менеджером, за которым клиент закреплён сейчас — как «Аналитика → По
// менеджерам», поэтому цифры совпадают.
import "server-only";
import { prisma } from "@/lib/db";
import { moneyOrNull } from "@/lib/mappers";
import { exactMarginsByMonth, monthKeyOf, monthlyMarginTotal, type OrderForTotals } from "@/lib/order-money";
import { planForMonth, type PlanEntry } from "@/lib/plan-core";
import type { SessionUser, SidebarPlan, VatRate } from "@/lib/types";

const DAY = 86_400_000;

/** Записи планов по менеджерам (все месяцы). */
export async function getPlanEntries(managerIds?: string[]): Promise<Map<string, PlanEntry[]>> {
  const rows = await prisma.managerPlan.findMany({
    where: managerIds ? { managerId: { in: managerIds } } : {},
    select: { managerId: true, fromMonth: true, amount: true },
  });
  const out = new Map<string, PlanEntry[]>();
  for (const r of rows) {
    const list = out.get(r.managerId) ?? [];
    list.push({ fromMonth: r.fromMonth, amount: moneyOrNull(r.amount) ?? 0 });
    out.set(r.managerId, list);
  }
  return out;
}

/** Планы на месяц: id менеджера → сумма (без записи — стандарт). */
export async function getPlansForMonth(managerIds: string[], month: string): Promise<Record<string, number>> {
  const entries = await getPlanEntries(managerIds);
  return Object.fromEntries(managerIds.map((id) => [id, planForMonth(entries.get(id) ?? [], month)]));
}

/** Маржа месяца: одного менеджера (managerId) или всех заявок (undefined). */
export async function monthMargin(month: string, managerId?: string): Promise<number> {
  const [y, m] = month.split("-").map(Number);
  // С запасом в сутки — граница месяца по Москве; точный отбор — monthKeyOf.
  const from = new Date(Date.UTC(y, m - 1, 1) - DAY);
  const to = new Date(Date.UTC(y, m, 1) + DAY);
  const rows = await prisma.order.findMany({
    where: { createdAt: { gte: from, lt: to }, ...(managerId ? { lead: { assignedManagerId: managerId } } : {}) },
    select: { clientRate: true, carrierRate: true, clientVat: true, carrierVat: true, createdAt: true },
  });
  const list: OrderForTotals[] = rows
    .filter((o) => monthKeyOf(o.createdAt) === month)
    .map((o) => ({
      clientRate: moneyOrNull(o.clientRate),
      carrierRate: moneyOrNull(o.carrierRate),
      clientVat: o.clientVat as VatRate,
      carrierVat: o.carrierVat as VatRate,
      createdAt: o.createdAt,
    }));
  return monthlyMarginTotal(exactMarginsByMonth(list));
}

/**
 * Блок «План» в боковом меню: менеджеру — свой план и своя маржа месяца;
 * Admin — план команды (сумма планов активных менеджеров) и вся маржа месяца
 * (= «Итого» в «Аналитике»).
 */
export async function getSidebarPlan(user: SessionUser, month = monthKeyOf(new Date())): Promise<SidebarPlan> {
  if (user.role === "ADMIN") {
    const managers = await prisma.user.findMany({ where: { role: "MANAGER", isActive: true }, select: { id: true } });
    const ids = managers.map((u) => u.id);
    const [plans, fact] = await Promise.all([getPlansForMonth(ids, month), monthMargin(month)]);
    const plan = Math.round(Object.values(plans).reduce((a, b) => a + b * 100, 0)) / 100;
    return { scope: "team", month, plan, fact, managers: ids.length };
  }
  const [plans, fact] = await Promise.all([getPlansForMonth([user.id], month), monthMargin(month, user.id)]);
  return { scope: "own", month, plan: plans[user.id], fact, managers: 1 };
}
