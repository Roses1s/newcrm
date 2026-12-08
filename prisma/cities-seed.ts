// Справочник городов (0.18.0): начальное заполнение и связывание точек
// маршрута со справочником. Используется в prepare-db (существующая база —
// один раз, при создании таблицы) и в seed (новая установка).

import { readFileSync } from "fs";
import { join } from "path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { cityKey, uniqueCityMatcher, type CitySeedRow } from "./cities-core";

type Db = PrismaClient | Prisma.TransactionClient;

/** 1117 городов России — HFLabs «Города России», CC BY-SA 4.0 (prisma/data/CITIES-SOURCE.md). */
export function loadCitySeed(): CitySeedRow[] {
  return JSON.parse(readFileSync(join(__dirname, "data", "cities.json"), "utf8")) as CitySeedRow[];
}

/** Заполнить справочник начальным списком. Возвращает число добавленных городов. */
export async function seedCities(db: Db): Promise<number> {
  const rows = loadCitySeed();
  const res = await db.city.createMany({
    data: rows.map(([name, region, fiasId, lat, lon, population]) => ({
      name,
      nameKey: cityKey(name),
      region,
      fiasId,
      lat,
      lon,
      population,
      source: "SEED" as const,
    })),
    skipDuplicates: true,
  });
  return res.count;
}

/**
 * Точки маршрута без города справочника, чьё название однозначно совпало с
 * городом справочника («г. москва» → «Москва»): связываются с ним, текст —
 * как в справочнике. Неоднозначные («Кировск») и незнакомые остаются как есть.
 * Возвращает число связанных точек.
 */
export async function linkStopsToCities(db: Db): Promise<number> {
  const cities = await db.city.findMany({ select: { id: true, name: true, nameKey: true } });
  const match = uniqueCityMatcher(cities);
  const stops = await db.orderStop.findMany({ where: { cityId: null, city: { not: null } }, select: { id: true, city: true } });
  // Группы по городу — один UPDATE на город.
  const groups = new Map<string, { name: string; ids: string[] }>();
  for (const s of stops) {
    const c = match(s.city);
    if (!c) continue;
    const g = groups.get(c.id) ?? { name: c.name, ids: [] };
    g.ids.push(s.id);
    groups.set(c.id, g);
  }
  let linked = 0;
  for (const [cityId, g] of groups) {
    const res = await db.orderStop.updateMany({ where: { id: { in: g.ids } }, data: { cityId, city: g.name } });
    linked += res.count;
  }
  return linked;
}
