// Справочник городов (0.18.0) на сервере: список для подсказок и связывание
// города точки маршрута со справочником. Справочник общий для всех —
// права менеджера здесь не проверяются, только вход в CRM.
import "server-only";
import { prisma } from "@/lib/db";
import { cityKey } from "../../prisma/cities-core";
import type { CityOption } from "@/lib/types";

type Db = Pick<typeof prisma, "city">;

/** Все города справочника для подсказок: крупные — первыми. */
export async function getCityOptions(): Promise<CityOption[]> {
  return prisma.city.findMany({
    select: { id: true, name: true, region: true, population: true },
    orderBy: [{ population: { sort: "desc", nulls: "last" } }, { name: "asc" }],
  });
}

/**
 * Город точки маршрута: выбран из подсказок (`cityId`) — текст как в
 * справочнике; введён вручную — связывается, если название однозначно
 * совпало с одним городом справочника («г. москва» → «Москва»), иначе
 * остаётся как введён, без города справочника («не из справочника»).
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
  return same.length === 1 ? { city: same[0].name, cityId: same[0].id } : { city, cityId: null };
}
