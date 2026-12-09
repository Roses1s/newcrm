// Справочник городов (0.18.0) на сервере: список для подсказок, связывание
// города точки маршрута со справочником, данные экрана «Города» (0.18.1).
// Справочник общий для всех — права менеджера здесь не проверяются, только
// вход в CRM (ссылки на чужие заявки на экране «Города» не даются).
import "server-only";
import { prisma } from "@/lib/db";
import { cityKey } from "../../prisma/cities-core";
import { groupSpellings, statsByCity, type ScreenStop } from "@/lib/city-screen";
import type { SessionPayload } from "@/lib/auth";
import type { CityOption, CityRow, CitySource, CitySpellingRow } from "@/lib/types";

type Db = Pick<typeof prisma, "city" | "cityAlias">;

/** Все города справочника для подсказок: крупные — первыми. */
export async function getCityOptions(): Promise<CityOption[]> {
  const rows = await prisma.city.findMany({
    select: { id: true, name: true, region: true, population: true, aliases: { select: { name: true } } },
    orderBy: [{ population: { sort: "desc", nulls: "last" } }, { name: "asc" }],
  });
  return rows.map((c) => ({ ...c, aliases: c.aliases.map((a) => a.name) }));
}

/** Данные экрана «Города»: написания не из справочника и города справочника. */
export async function getCitiesScreen(viewer: SessionPayload): Promise<{
  spellings: CitySpellingRow[];
  cities: CityRow[];
  regions: string[];
}> {
  const [stops, cities] = await Promise.all([
    prisma.orderStop.findMany({
      where: { city: { not: null } },
      select: {
        city: true,
        cityId: true,
        order: { select: { id: true, number: true, orderDate: true, lead: { select: { assignedManagerId: true } } } },
      },
    }),
    prisma.city.findMany({
      select: { id: true, name: true, region: true, source: true, population: true, aliases: { select: { id: true, name: true }, orderBy: { name: "asc" } } },
      orderBy: [{ population: { sort: "desc", nulls: "last" } }, { name: "asc" }],
    }),
  ]);
  const isAdmin = viewer.role === "ADMIN";
  const screenStops: ScreenStop[] = stops.map((s) => ({
    city: s.city,
    cityId: s.cityId,
    order: {
      id: s.order.id,
      number: s.order.number,
      createdAt: s.order.orderDate.toISOString(),
      canOpen: isAdmin || s.order.lead.assignedManagerId === viewer.userId,
    },
  }));
  const stats = statsByCity(screenStops);
  const empty = { orderCount: 0, lastOrderAt: null, orders: [] };
  return {
    spellings: groupSpellings(screenStops),
    cities: cities.map((c) => ({
      id: c.id,
      name: c.name,
      region: c.region,
      source: c.source as CitySource,
      aliases: c.aliases,
      ...(stats.get(c.id) ?? empty),
    })),
    regions: [...new Set(cities.map((c) => c.region).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b, "ru")),
  };
}

/**
 * Город точки маршрута: выбран из подсказок (`cityId`) — текст как в
 * справочнике; введён вручную — связывается, если название однозначно
 * совпало с одним городом справочника («г. москва» → «Москва») или (0.18.1)
 * с запомненным другим написанием («Питер»), иначе остаётся как введён, без
 * города справочника («не из справочника»).
 */
export async function resolveStopCity(
  db: Db,
  city: string | null,
  cityId: string | null | undefined,
): Promise<{ city: string | null; cityId: string | null }> {
  if (!city) return { city: null, cityId: null };
  if (cityId) {
    const picked = await db.city.findUnique({ where: { id: cityId }, select: { id: true, name: true } });
    if (picked) return { city: picked.name, cityId: picked.id };
  }
  const key = cityKey(city);
  if (!key) return { city: null, cityId: null };
  const same = await db.city.findMany({ where: { nameKey: key }, select: { id: true, name: true }, take: 2 });
  if (same.length === 1) return { city: same[0].name, cityId: same[0].id };
  // Другое написание (0.18.1): «Питер» → Санкт-Петербург.
  if (same.length === 0) {
    const alias = await db.cityAlias.findUnique({ where: { nameKey: key }, select: { city: { select: { id: true, name: true } } } });
    if (alias) return { city: alias.city.name, cityId: alias.city.id };
  }
  return { city, cityId: null };
}
