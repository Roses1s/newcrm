// Справочник перевозчиков (0.17.2) на сервере: список для раздела
// «Перевозчики» и подсказок в форме заявки, автодобавление при сохранении
// заявки. Справочник общий для всех (решение А1): права менеджера здесь не
// проверяются — только вход в CRM.
import "server-only";
import { prisma } from "@/lib/db";
import { isUniqueViolation } from "@/lib/prisma-errors";
import { carrierMatcher, carrierNameKey, cleanText, validInn } from "../../prisma/carriers-core";
import { withoutVat } from "@/lib/order-money";
import { tripRoute } from "@/lib/carrier-trips";
import type { SessionPayload } from "@/lib/auth";
import type { CarrierOption, CarrierRow, CarrierTrip } from "@/lib/types";

const OPTION_SELECT = { id: true, name: true, inn: true, contact: true, email: true } as const;

/** Перевозчики для подсказок в форме заявки — по названию. */
export async function getCarrierOptions(): Promise<CarrierOption[]> {
  return prisma.carrier.findMany({ select: OPTION_SELECT, orderBy: [{ name: "asc" }, { id: "asc" }] });
}

/**
 * Раздел «Перевозчики»: записи справочника и по каждой — сколько заявок с ним
 * и дата последней («Дата заявки»). Считаются все заявки CRM (справочник
 * общий); заявка привязывается по ИНН, без ИНН — по названию (carrierMatcher).
 */
export async function getCarriers(): Promise<CarrierRow[]> {
  const [carriers, orders] = await Promise.all([
    prisma.carrier.findMany({
      select: { ...OPTION_SELECT, nameKey: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.order.findMany({
      where: { OR: [{ carrierName: { not: null } }, { carrierInn: { not: null } }] },
      select: { carrierName: true, carrierInn: true, createdAt: true },
    }),
  ]);
  const match = carrierMatcher(carriers);
  const stats = new Map<string, { count: number; last: Date }>();
  for (const o of orders) {
    const id = match(o);
    if (!id) continue;
    const s = stats.get(id);
    if (!s) stats.set(id, { count: 1, last: o.createdAt });
    else {
      s.count += 1;
      if (o.createdAt > s.last) s.last = o.createdAt;
    }
  }
  return carriers.map((c) => {
    const s = stats.get(c.id);
    return {
      id: c.id,
      name: c.name,
      inn: c.inn,
      contact: c.contact,
      email: c.email,
      orderCount: s?.count ?? 0,
      lastOrderAt: s ? s.last.toISOString() : null,
    };
  });
}

/**
 * Автодобавление (решение Б1): после сохранения заявки её перевозчик попадает
 * в справочник, если его там нет. Узнаём по ИНН, без ИНН — по названию.
 * Найденной записи дописываются только пустые поля (ИНН, контакт, e-mail):
 * на странице заявки поля сохраняются по одному, и так не появляются дубли
 * «название без ИНН» + «то же название с ИНН». Заполненные поля справочника
 * не перезаписываются. Ошибка справочника сохранение заявки не отменяет.
 */
export async function ensureCarrier(order: {
  carrierName?: string | null;
  carrierInn?: string | null;
  carrierContact?: string | null;
  carrierEmail?: string | null;
}): Promise<void> {
  const name = cleanText(order.carrierName);
  const nameKey = carrierNameKey(name);
  const inn = validInn(order.carrierInn);
  const contact = cleanText(order.carrierContact);
  const email = cleanText(order.carrierEmail)?.toLowerCase() ?? null;
  if (!inn && !nameKey) return;

  const fillEmpty = async (c: { id: string; inn: string | null; contact: string | null; email: string | null }) => {
    const data = {
      ...(inn && !c.inn ? { inn } : {}),
      ...(contact && !c.contact ? { contact } : {}),
      ...(email && !c.email ? { email } : {}),
    };
    if (Object.keys(data).length) await prisma.carrier.update({ where: { id: c.id }, data });
  };

  try {
    if (inn) {
      const byInn = await prisma.carrier.findUnique({ where: { inn } });
      if (byInn) return await fillEmpty(byInn);
      if (!nameKey) return; // без названия запись не создаём
      const sameName = await prisma.carrier.findFirst({ where: { nameKey, inn: null }, orderBy: { createdAt: "asc" } });
      if (sameName) return await fillEmpty(sameName);
    } else {
      const sameName = await prisma.carrier.findFirst({ where: { nameKey }, orderBy: [{ inn: "asc" }, { createdAt: "asc" }] });
      if (sameName) return await fillEmpty(sameName);
    }
    await prisma.carrier.create({ data: { name: name as string, nameKey, inn, contact, email } });
  } catch (e) {
    // Тот же ИНН только что добавили параллельно — запись уже есть.
    if (isUniqueViolation(e)) return;
    console.error("Справочник перевозчиков: не удалось добавить перевозчика", e);
  }
}

/**
 * Рейсы для справочника направлений (0.17.3): заявки, где указаны перевозчик
 * и его ставка (все статусы, за всё время). Клиент и его ставка не
 * выбираются — направления видят все. `carrierId` — только рейсы этого
 * перевозчика (карточка перевозчика).
 */
export async function getCarrierTrips(viewer: SessionPayload, carrierId?: string): Promise<CarrierTrip[]> {
  const [carriers, orders] = await Promise.all([
    prisma.carrier.findMany({ select: { id: true, nameKey: true, inn: true } }),
    prisma.order.findMany({
      where: { carrierRate: { not: null }, OR: [{ carrierName: { not: null } }, { carrierInn: { not: null } }] },
      select: {
        id: true,
        number: true,
        createdAt: true,
        carrierName: true,
        carrierInn: true,
        vehicleType: true,
        weightTons: true,
        carrierRate: true,
        carrierVat: true,
        lead: { select: { assignedManagerId: true } },
        stops: { select: { kind: true, position: true, city: true, cityId: true, cityRef: { select: { region: true } } } },
      },
    }),
  ]);
  const match = carrierMatcher(carriers);
  const isAdmin = viewer.role === "ADMIN";
  const trips: CarrierTrip[] = [];
  for (const o of orders) {
    const route = tripRoute(o.stops);
    const name = cleanText(o.carrierName) ?? (validInn(o.carrierInn) ? `ИНН ${validInn(o.carrierInn)}` : null);
    if (!route || !name || o.carrierRate == null) continue;
    const id = match(o);
    if (carrierId && id !== carrierId) continue;
    const rate = Number(o.carrierRate);
    trips.push({
      orderId: o.id,
      number: o.number,
      createdAt: o.createdAt.toISOString(),
      ...route,
      carrierId: id,
      carrierName: name,
      vehicleType: o.vehicleType,
      weightTons: o.weightTons,
      rate,
      vat: o.carrierVat,
      rateNet: withoutVat(rate, o.carrierVat) ?? rate,
      canOpen: isAdmin || o.lead.assignedManagerId === viewer.userId,
    });
  }
  return trips.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.number - a.number);
}

/** Запись справочника для карточки перевозчика (null — нет такой). */
export async function getCarrier(id: string): Promise<CarrierRow | null> {
  const all = await getCarriers();
  return all.find((c) => c.id === id) ?? null;
}
