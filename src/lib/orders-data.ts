// Загрузка данных разделов «Заявки» и «Клиенты» на сервере (с учётом прав).
import "server-only";
import { prisma } from "@/lib/db";
import { getOrderStatusMeta } from "@/lib/constants";
import { ORDER_INCLUDE, leadLogoUrl, moneyOrNull, toOrderDTO, type OrderWithRelations } from "@/lib/mappers";
import { fromKopecks, toKopecks } from "@/lib/utils";
import { APP_TIME_ZONE } from "@/lib/utils";
import { exactMarginsByMonth, monthlyMarginTotal, monthlyToStrings, monthQueryRange, type OrderForTotals } from "@/lib/order-money";
import { buildManagerStats, buildMonthlyStats, sortPeriods, type ManagerStat, type ManagerTotals, type MonthStat } from "@/lib/monthly-stats";
import type { ClientRow, LeadOption, LeadStageInfo, OrderDTO, OrderStatus, TagDTO, VatRate } from "@/lib/types";

/**
 * Чьи данные показывать: Manager — всегда только свои;
 * Admin — все (managerId = null) или выбранного менеджера.
 */
export function scopeManagerId(
  session: { userId: string; role: string },
  requested: string | null | undefined,
): string | null {
  if (session.role !== "ADMIN") return session.userId;
  return requested && requested !== "all" ? requested : null;
}

export async function getOrders(
  managerId: string | null,
  leadId?: string,
): Promise<OrderDTO[]> {
  const raw = (await prisma.order.findMany({
    where: {
      ...(leadId ? { leadId } : {}),
      ...(managerId ? { lead: { assignedManagerId: managerId } } : {}),
    },
    include: ORDER_INCLUDE,
    orderBy: { number: "desc" },
  })) as unknown as OrderWithRelations[];
  return raw.map(toOrderDTO);
}

/** Итоги по месяцам для «Аналитики» (0.16.0); managerId — как в getOrders. */
export async function getMonthlyStats(managerId: string | null): Promise<MonthStat[]> {
  const rows = await prisma.order.findMany({
    where: managerId ? { lead: { assignedManagerId: managerId } } : {},
    select: { clientRate: true, carrierRate: true, clientVat: true, carrierVat: true, createdAt: true },
  });
  return buildMonthlyStats(
    rows.map((o) => ({
      clientRate: moneyOrNull(o.clientRate),
      carrierRate: moneyOrNull(o.carrierRate),
      clientVat: o.clientVat as VatRate,
      carrierVat: o.carrierVat as VatRate,
      createdAt: o.createdAt,
    })),
  );
}

/**
 * «Аналитика → По менеджерам» (0.17.1, только Admin). Заявки и лиды — за
 * менеджером, за которым клиент закреплён сейчас. period — «YYYY-MM» или null
 * (за всё время). Также — месяцы для переключателя.
 */
export async function getManagerStats(
  period: string | null,
  currentMonth: string,
): Promise<{ rows: ManagerStat[]; total: ManagerTotals; periods: string[] }> {
  // За месяц — только заявки и лиды этого месяца (с запасом в сутки, точный
  // отбор — в buildManagerStats), а не вся база (0.19.6).
  const range = period ? monthQueryRange(period) : undefined;
  const [orders, leads, ownerRows, monthRows] = await Promise.all([
    prisma.order.findMany({
      where: range ? { createdAt: range } : {},
      select: {
        clientRate: true,
        carrierRate: true,
        clientVat: true,
        carrierVat: true,
        createdAt: true,
        lead: { select: { assignedManagerId: true } },
      },
    }),
    prisma.lead.findMany({ where: range ? { createdAt: range } : {}, select: { assignedManagerId: true, createdAt: true } }),
    // Все, за кем закреплены лиды (не только в этом месяце).
    prisma.lead.findMany({
      where: { assignedManagerId: { not: null } },
      distinct: ["assignedManagerId"],
      select: { assignedManagerId: true },
    }),
    // Месяцы для переключателя — где есть заявки или лиды (по МСК), без
    // загрузки самих строк.
    prisma.$queryRaw<{ m: string }[]>`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${APP_TIME_ZONE}, 'YYYY-MM') AS m FROM "Order"
      UNION
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${APP_TIME_ZONE}, 'YYYY-MM') AS m FROM "Lead"`,
  ]);
  // Все менеджеры + любой, за кем закреплены лиды (например, менеджер, ставший Admin).
  const owners = ownerRows.map((l) => l.assignedManagerId).filter((id): id is string => !!id);
  const people = await prisma.user.findMany({
    where: { OR: [{ role: "MANAGER" }, { id: { in: owners } }] },
    select: { id: true, name: true, isActive: true },
  });
  const { rows, total } = buildManagerStats(
    orders.map((o) => ({
      managerId: o.lead.assignedManagerId,
      clientRate: moneyOrNull(o.clientRate),
      carrierRate: moneyOrNull(o.carrierRate),
      clientVat: o.clientVat as VatRate,
      carrierVat: o.carrierVat as VatRate,
      createdAt: o.createdAt,
    })),
    leads.map((l) => ({ managerId: l.assignedManagerId, createdAt: l.createdAt })),
    people,
    period,
  );
  return { rows, total, periods: sortPeriods(monthRows.map((r) => r.m), currentMonth) };
}

/** Лиды, из которых можно создать заявку (выпадающий список в форме). */
export async function getLeadOptions(managerId: string | null): Promise<LeadOption[]> {
  const leads = await prisma.lead.findMany({
    // Клиенту в отказе (0.19.1) заявку не создать — его в списке нет.
    where: { assignedManagerId: managerId ?? { not: null } },
    select: {
      id: true,
      company: true,
      contactName: true,
      phone: true,
      assignedManager: { select: { name: true } },
    },
    orderBy: { company: "asc" },
  });
  return leads.map(
    (l: {
      id: string;
      company: string;
      contactName: string | null;
      phone: string;
      assignedManager: { name: string } | null;
    }) => ({
      id: l.id,
      company: l.company,
      contactName: l.contactName,
      phone: l.phone,
      managerName: l.assignedManager?.name ?? "—",
    }),
  );
}

type ClientOrderRow = {
  status: string;
  /** DECIMAL из БД (Prisma.Decimal). */
  clientRate: { toString(): string } | number | null;
  carrierRate: { toString(): string } | number | null;
  clientVat: string;
  carrierVat: string;
  createdAt: Date;
};

/**
 * Клиенты — все лиды CRM (с заявками и без).
 * Manager видит в списке и чужих клиентов, но только название, этап и
 * ответственного; открыть карточку чужого клиента нельзя. Клиента в отказе
 * (0.19.1) открыть может любой (только чтение), но его заявки и суммы видит
 * только Admin.
 * Admin видит всё; managerId — необязательный фильтр админа по менеджеру.
 */
export async function getClients(
  viewer: { userId: string; role: string },
  managerId: string | null,
): Promise<ClientRow[]> {
  const isAdmin = viewer.role === "ADMIN";
  const leads = (await prisma.lead.findMany({
    where: isAdmin && managerId ? { assignedManagerId: managerId } : {},
    select: {
      id: true,
      company: true,
      logoKey: true,
      contactName: true,
      phone: true,
      inn: true,
      refusalReason: true,
      refusedAt: true,
      stage: { select: { id: true, name: true, color: true } },
      tags: {
        select: { tag: { select: { id: true, name: true, color: true } } },
        orderBy: { createdAt: "asc" },
      },
      assignedManagerId: true,
      assignedManager: { select: { id: true, name: true } },
      orders: {
        select: { status: true, clientRate: true, carrierRate: true, clientVat: true, carrierVat: true, createdAt: true },
      },
    },
    orderBy: { company: "asc" },
  })) as unknown as {
    id: string;
    company: string;
    logoKey: string | null;
    contactName: string | null;
    phone: string;
    inn: string | null;
    refusalReason: string | null;
    refusedAt: Date | null;
    stage: LeadStageInfo | null;
    tags: { tag: TagDTO }[];
    assignedManagerId: string | null;
    assignedManager: { id: string; name: string } | null;
    orders: ClientOrderRow[];
  }[];

  return leads.map((l): ClientRow => {
    const full = isAdmin || (l.assignedManagerId !== null && l.assignedManagerId === viewer.userId);
    const refusal = l.refusedAt ? { reason: l.refusalReason ?? "—", at: l.refusedAt.toISOString() } : null;
    if (!full) {
      // Чужой клиент: только то, что нужно, чтобы не дублировать клиента —
      // название, контакт, ИНН, теги (0.16.2), телефон и дата последней заявки
      // (0.16.3), этап, менеджер. Число заявок и суммы в браузер не передаются.
      let last: Date | null = null;
      for (const o of l.orders) if (!last || o.createdAt > last) last = o.createdAt;
      return {
        id: l.id,
        company: l.company,
        logoUrl: leadLogoUrl(l.id, l.logoKey),
        stage: l.stage,
        manager: l.assignedManager,
        refusal,
        // Клиента в отказе может открыть любой (только чтение, 0.19.1).
        canOpen: refusal !== null,
        contactName: l.contactName,
        phone: l.phone,
        inn: l.inn,
        tags: l.tags.map((t) => t.tag),
        ordersCount: null,
        activeOrdersCount: null,
        turnover: null,
        margin: null,
        marginByMonth: null,
        lastOrderAt: last ? last.toISOString() : null,
      };
    }

    let turnover = 0;
    const forTotals: OrderForTotals[] = [];
    let active = 0;
    let last: Date | null = null;
    for (const o of l.orders) {
      const status = o.status as OrderStatus;
      if (getOrderStatusMeta(status).active) active++;
      if (!last || o.createdAt > last) last = o.createdAt;
      // Суммы — в копейках (точно).
      const client = moneyOrNull(o.clientRate);
      const carrier = moneyOrNull(o.carrierRate);
      turnover += toKopecks(client ?? 0);
      forTotals.push({
        clientRate: client,
        carrierRate: carrier,
        clientVat: o.clientVat as VatRate,
        carrierVat: o.carrierVat as VatRate,
        createdAt: o.createdAt,
      });
    }
    // Маржа клиента — по правилу реестра «по месяцам» (0.16.0).
    const byMonth = exactMarginsByMonth(forTotals);
    return {
      id: l.id,
      company: l.company,
      logoUrl: leadLogoUrl(l.id, l.logoKey),
      stage: l.stage,
      manager: l.assignedManager,
      refusal,
      canOpen: true,
      contactName: l.contactName,
      phone: l.phone,
      inn: l.inn,
      tags: l.tags.map((t) => t.tag),
      ordersCount: l.orders.length,
      activeOrdersCount: active,
      turnover: fromKopecks(turnover),
      margin: monthlyMarginTotal(byMonth),
      marginByMonth: monthlyToStrings(byMonth),
      lastOrderAt: last ? last.toISOString() : null,
    };
  });
}
