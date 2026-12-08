// Подсказки городов (0.18.0): поиск по справочнику в браузере. Чистые
// функции без базы — для полей города и unit-тестов.

import { cityKey } from "../../prisma/cities-core";
import type { CityOption } from "@/lib/types";

export const MAX_CITY_SUGGESTIONS = 8;

const norm = (v: string) => v.toLowerCase().replace(/ё/g, "е");

/** Насколько название подходит под ввод: 0 — точно … 4 — где-то внутри; null — нет. */
function nameRank(name: string, whole: string, first: string): number | null {
  if (name === whole) return 0;
  if (name.startsWith(whole)) return 1;
  if (name.startsWith(first)) return 2;
  if (name.split(/[\s-]+/).some((w) => w.startsWith(first))) return 3;
  if (name.includes(first)) return 4;
  return null;
}

/**
 * Города под ввод. Первое слово ищется в названии: точное совпадение, затем
 * начало названия, начало слова в названии («новгород» → Нижний Новгород),
 * затем любое вхождение. Другие написания (0.18.1, «питер») ищутся так же,
 * но после названий. Остальные слова — в названии или регионе
 * («кировск мурм» → Кировск, Мурманская обл). При равенстве — крупнее выше.
 */
export function matchCities(list: CityOption[], query: string, max = MAX_CITY_SUGGESTIONS): CityOption[] {
  const words = cityKey(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const [first, ...rest] = words;
  const whole = words.join(" ");
  const scored: { c: CityOption; rank: number }[] = [];
  for (const c of list) {
    const name = norm(c.name);
    let rank = nameRank(name, whole, first);
    if (rank === null) {
      const byAlias = (c.aliases ?? [])
        .map((a) => nameRank(cityKey(a), whole, first))
        .filter((r): r is number => r !== null);
      if (!byAlias.length) continue;
      rank = 0.5 + Math.min(...byAlias);
    }
    const hay = `${name} ${norm(c.region ?? "")}`;
    if (rank > 1 && !rest.every((w) => hay.includes(w))) continue;
    scored.push({ c, rank });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || (b.c.population ?? -1) - (a.c.population ?? -1) || a.c.name.localeCompare(b.c.name, "ru"))
    .slice(0, max)
    .map((x) => x.c);
}

/**
 * Город справочника, с которым сервер сам свяжет введённый текст: название
 * совпало ровно с одним городом, а если ни с одним — другое написание
 * (0.18.1). null — пусто, неоднозначно или нет такого.
 */
export function uniqueCity(list: CityOption[], text: string): CityOption | null {
  const key = cityKey(text);
  if (!key) return null;
  const same = list.filter((c) => cityKey(c.name) === key);
  if (same.length) return same.length === 1 ? same[0] : null;
  return list.find((c) => (c.aliases ?? []).some((a) => cityKey(a) === key)) ?? null;
}
