// Загрузка данных разделов «Заявки» и «Клиенты» на сервере (с учётом прав).
import "server-only";
import { prisma } from "@/lib/db";
import { getOrderStatusMeta } from "@/lib/constants";
import { ORDER_INCLUDE, toOrderDTO, type OrderWithRelations } from "@/lib/mappers";
import type { ClientRow, LeadOption, OrderDTO, OrderStatus } from "@/lib/types";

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

/** Лиды, из которых можно создать заявку (выпадающий список в форме). */
export async function getLeadOptions(managerId: string | null): Promise<LeadOption[]> {
  const leads = await prisma.lead.findMany({
    where: managerId ? { assignedManagerId: managerId } : {},
    select: {
      id: true,
      company: true,
      contactName: true,
      phone: true,
      route: true,
      cargoType: true,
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
      route: string | null;
      cargoType: string | null;
      assignedManager: { name: string };
    }) => ({
      id: l.id,
      company: l.company,
      contactName: l.contactName,
      phone: l.phone,
      route: l.route,
      cargoType: l.cargoType,
      managerName: l.assignedManager.name,
    }),
  );
}

type ClientOrderRow = {
  status: string;
  clientRate: number | null;
  carrierRate: number | null;
  createdAt: Date;
};

/** Клиенты — лиды, по которым есть хотя бы одна заявка. */
export async function getClients(managerId: string | null): Promise<ClientRow[]> {
  const leads = (await prisma.lead.findMany({
    where: {
      orders: { some: {} },
      ...(managerId ? { assignedManagerId: managerId } : {}),
    },
    select: {
      id: true,
      company: true,
      contactName: true,
      phone: true,
      assignedManager: { select: { id: true, name: true } },
      orders: {
        select: { status: true, clientRate: true, carrierRate: true, createdAt: true },
      },
    },
  })) as unknown as {
    id: string;
    company: string;
    contactName: string | null;
    phone: string;
    assignedManager: { id: string; name: string };
    orders: ClientOrderRow[];
  }[];

  const rows: ClientRow[] = leads.map((l) => {
    let turnover = 0;
    let margin = 0;
    let active = 0;
    let last: Date | null = null;
    for (const o of l.orders) {
      const status = o.status as OrderStatus;
      if (getOrderStatusMeta(status).active) active++;
      if (!last || o.createdAt > last) last = o.createdAt;
      if (status === "CANCELLED") continue;
      turnover += o.clientRate ?? 0;
      if (o.clientRate != null && o.carrierRate != null) {
        margin += o.clientRate - o.carrierRate;
      }
    }
    return {
      id: l.id,
      company: l.company,
      contactName: l.contactName,
      phone: l.phone,
      manager: l.assignedManager,
      ordersCount: l.orders.length,
      activeOrdersCount: active,
      turnover,
      margin,
      lastOrderAt: last ? last.toISOString() : null,
    };
  });

  // Сначала клиенты с последними заявками.
  rows.sort((a, b) => (b.lastOrderAt ?? "").localeCompare(a.lastOrderAt ?? ""));
  return rows;
}
