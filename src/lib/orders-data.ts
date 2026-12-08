// Загрузка данных разделов «Заявки» и «Клиенты» на сервере (с учётом прав).
import "server-only";
import { prisma } from "@/lib/db";
import { getOrderStatusMeta } from "@/lib/constants";
import { ORDER_INCLUDE, leadLogoUrl, moneyOrNull, toOrderDTO, type OrderWithRelations } from "@/lib/mappers";
import { fromKopecks, toKopecks } from "@/lib/utils";
import { exactMarginsByMonth, monthlyMarginTotal, monthlyToStrings, type OrderForTotals } from "@/lib/order-money";
import { buildManagerStats, buildMonthlyStats, periodOptions, type ManagerStat, type ManagerTotals, type MonthStat } from "@/lib/monthly-stats";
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
  const [orders, leads] = await Promise.all([
    prisma.order.findMany({
      select: {
        clientRate: true,
        carrierRate: true,
        clientVat: true,
        carrierVat: true,
        createdAt: true,
        lead: { select: { assignedManagerId: true } },
      },
    }),
    prisma.lead.findMany({ select: { assignedManagerId: true, createdAt: true } }),
  ]);
  // Все менеджеры + любой, за кем закреплены лиды (например, менеджер, ставший Admin).
  const owners = [...new Set(leads.map((l) => l.assignedManagerId))];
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
  return { rows, total, periods: periodOptions([...orders, ...leads].map((x) => x.createdAt), currentMonth) };
}

/** Подсказки для пилюль городов — города точек маршрута всех заявок (0.15.0). */
export async function getCitySuggestions(): Promise<string[]> {
  const rows = await prisma.orderStop.findMany({
    where: { city: { not: null } },
    select: { city: true },
    distinct: ["city"],
    take: 300,
  });
  return rows
    .map((r) => r.city)
    .filter((c): c is string => !!c)
    .sort((a, b) => a.localeCompare(b, "ru"));
}

/** Лиды, из которых можно создать заявку (выпадающий список в форме). */
export async function getLeadOptions(managerId: string | null): Promise<LeadOption[]> {
  const leads = await prisma.lead.findMany({
    where: managerId ? { assignedManagerId: managerId } : {},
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
      assignedManager: { name: string };
    }) => ({
      id: l.id,
      company: l.company,
      contactName: l.contactName,
      phone: l.phone,
      managerName: l.assignedManager.name,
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
 * ответственного; открыть карточку чужого клиента нельзя.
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
    stage: LeadStageInfo;
    tags: { tag: TagDTO }[];
    assignedManagerId: string;
    assignedManager: { id: string; name: string };
    orders: ClientOrderRow[];
  }[];

  return leads.map((l): ClientRow => {
    const canOpen = isAdmin || l.assignedManagerId === viewer.userId;
    if (!canOpen) {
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
        canOpen: false,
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
