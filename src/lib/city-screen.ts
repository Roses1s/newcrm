// Экран «Города» (0.18.1): группировка точек маршрута по городу справочника
// и по написанию. Чистые функции без базы — для сервера и unit-тестов.

import { cityKey, cityLabel } from "../../prisma/cities-core";
import type { CityOrderRef, CitySpellingRow } from "@/lib/types";

/** Точка маршрута с заявкой — то, что нужно экрану. */
export type ScreenStop = {
  city: string | null;
  cityId: string | null;
  order: { id: string; number: number; createdAt: string; canOpen: boolean };
};

/** Заявки и дата последней из точек одного города или написания. */
export type OrderStats = { orderCount: number; lastOrderAt: string | null; orders: CityOrderRef[] };

export function orderStats(stops: ScreenStop[]): OrderStats {
  const byId = new Map<string, ScreenStop["order"]>();
  for (const s of stops) byId.set(s.order.id, s.order);
  const orders = [...byId.values()].sort((a, b) => b.number - a.number);
  const lastOrderAt = orders.reduce<string | null>((m, o) => (m && m > o.createdAt ? m : o.createdAt), null);
  return { orderCount: orders.length, lastOrderAt, orders: orders.map((o) => ({ number: o.number, canOpen: o.canOpen })) };
}

/** Точки, связанные с городами справочника, — по id города. */
export function statsByCity(stops: ScreenStop[]): Map<string, OrderStats> {
  const groups = new Map<string, ScreenStop[]>();
  for (const s of stops) if (s.cityId) groups.set(s.cityId, [...(groups.get(s.cityId) ?? []), s]);
  return new Map([...groups].map(([id, list]) => [id, orderStats(list)]));
}

/**
 * Написания не из справочника: точки без города справочника, по cityKey
 * («г. Питер», «питер» — одна строка). Название — самое частое написание
 * (при равенстве — из самой свежей заявки). Порядок: больше заявок — выше,
 * затем по алфавиту.
 */
export function groupSpellings(stops: ScreenStop[]): CitySpellingRow[] {
  const groups = new Map<string, ScreenStop[]>();
  for (const s of stops) {
    if (s.cityId) continue;
    const key = cityKey(s.city);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const rows: CitySpellingRow[] = [];
  for (const [key, list] of groups) {
    const freq = new Map<string, { n: number; last: string }>();
    for (const s of list) {
      const text = cityLabel(s.city);
      const f = freq.get(text) ?? { n: 0, last: "" };
      freq.set(text, { n: f.n + 1, last: f.last > s.order.createdAt ? f.last : s.order.createdAt });
    }
    const variants = [...freq.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last.localeCompare(a[1].last));
    rows.push({ key, name: variants[0][0], variants: variants.map(([v]) => v), ...orderStats(list) });
  }
  return rows.sort((a, b) => b.orderCount - a.orderCount || a.name.localeCompare(b.name, "ru"));
}

/** Строка подходит под поиск в шапке: каждое слово — в названии, регионе или написаниях. */
export function cityRowMatches(texts: (string | null | undefined)[], words: string[]): boolean {
  if (!words.length) return true;
  const hay = texts
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/ё/g, "е");
  return words.every((w) => hay.includes(w));
}
