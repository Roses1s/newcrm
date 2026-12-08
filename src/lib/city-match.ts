// Подсказки городов (0.18.0): поиск по справочнику в браузере. Чистые
// функции без базы — для полей города и unit-тестов.

import { cityKey } from "../../prisma/cities-core";
import type { CityOption } from "@/lib/types";

export const MAX_CITY_SUGGESTIONS = 8;

const norm = (v: string) => v.toLowerCase().replace(/ё/g, "е");

/**
 * Города под ввод. Первое слово ищется в названии: точное совпадение, затем
 * начало названия, начало слова в названии («новгород» → Нижний Новгород),
 * затем любое вхождение. Остальные слова — в названии или регионе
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
    let rank: number;
    if (name === whole) rank = 0;
    else if (name.startsWith(whole)) rank = 1;
    else if (name.startsWith(first)) rank = 2;
    else if (name.split(/[\s-]+/).some((w) => w.startsWith(first))) rank = 3;
    else if (name.includes(first)) rank = 4;
    else continue;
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
 * совпало ровно с одним городом. null — пусто, неоднозначно или нет такого.
 */
export function uniqueCity(list: CityOption[], text: string): CityOption | null {
  const key = cityKey(text);
  if (!key) return null;
  const same = list.filter((c) => cityKey(c.name) === key);
  return same.length === 1 ? same[0] : null;
}
