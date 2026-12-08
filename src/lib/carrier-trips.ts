// Справочник направлений (0.17.3): какой перевозчик откуда и куда ездил и за
// какую ставку. Всё считается из заявок — отдельных данных нет. Здесь —
// чистые функции без базы (для сервера, браузера и unit-тестов).

import type { CarrierTrip, DirectionRow } from "@/lib/types";

/** Город без «г.» / «город» и лишних пробелов: «г. Москва» → «Москва». */
export function cityLabel(city: string | null | undefined): string {
  return (city ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(г\.|г |город )\s*/i, "")
    .trim();
}

/** Город для сравнения: «г. Москва», «москва», «МОСКВА» — один город. */
export function cityKey(city: string | null | undefined): string {
  return cityLabel(city).toLowerCase().replace(/ё/g, "е");
}

/**
 * Маршрут рейса: первый город загрузки → последний город выгрузки (решение
 * 1а); остальные города (загрузки, затем выгрузки) — промежуточные. null —
 * нет города загрузки или выгрузки.
 */
export function tripRoute(stops: { kind: "LOADING" | "UNLOADING"; position: number; city: string | null }[]): {
  from: string;
  to: string;
  via: string[];
} | null {
  const sorted = [...stops].sort((a, b) => a.position - b.position);
  const loading = sorted.filter((s) => s.kind === "LOADING" && cityLabel(s.city));
  const unloading = sorted.filter((s) => s.kind === "UNLOADING" && cityLabel(s.city));
  if (!loading.length || !unloading.length) return null;
  const via = [...loading.slice(1), ...unloading.slice(0, -1)].map((s) => cityLabel(s.city));
  return { from: cityLabel(loading[0].city), to: cityLabel(unloading[unloading.length - 1].city), via };
}

const newestFirst = (a: CarrierTrip, b: CarrierTrip) =>
  b.createdAt.localeCompare(a.createdAt) || b.number - a.number;

/**
 * Направления из рейсов: группа — пара «откуда → куда» (без учёта регистра,
 * «ё» и «г.»). Название города — как в самом свежем рейсе. Порядок: больше
 * рейсов — выше, при равенстве — свежее последний рейс.
 */
export function buildDirections(trips: CarrierTrip[]): DirectionRow[] {
  const groups = new Map<string, CarrierTrip[]>();
  for (const t of trips) {
    const key = `${cityKey(t.from)}→${cityKey(t.to)}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const rows: DirectionRow[] = [];
  for (const [key, list] of groups) {
    const sorted = [...list].sort(newestFirst);
    const last = sorted[0];
    const carriers = new Set(sorted.map((t) => t.carrierId ?? `name:${t.carrierName.toLowerCase().replace(/ё/g, "е")}`));
    rows.push({
      key,
      from: last.from,
      to: last.to,
      trips: sorted,
      carrierCount: carriers.size,
      last,
      minRate: Math.min(...sorted.map((t) => t.rate)),
      maxRate: Math.max(...sorted.map((t) => t.rate)),
      minNet: Math.min(...sorted.map((t) => t.rateNet)),
      maxNet: Math.max(...sorted.map((t) => t.rateNet)),
    });
  }
  return rows.sort((a, b) => b.trips.length - a.trips.length || newestFirst(a.last, b.last));
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е");
}

/** Слова поиска в шапке. */
export function searchWords(query: string): string[] {
  return normalize(query.trim()).split(/\s+/).filter(Boolean);
}

/** Рейс подходит под поиск: каждое слово — в городах, перевозчике или кузове. */
export function tripMatches(t: CarrierTrip, words: string[]): boolean {
  if (!words.length) return true;
  const hay = normalize([t.from, t.to, ...t.via, t.carrierName, t.vehicleType ?? "", String(t.number)].join(" "));
  return words.every((w) => hay.includes(w));
}
