// Справочник городов (0.18.0): общие функции сервера, prepare-db и seed.
// Без обращения к базе и файлам — их можно импортировать и в браузерный код.

/** Город без «г.» / «город» и лишних пробелов: «г. Москва» → «Москва». */
export function cityLabel(city: string | null | undefined): string {
  return (city ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(г\.|г |город )\s*/i, "")
    .trim();
}

/** Город для сравнения: «г. Москва», «москва», «МОСКВА» — один город; «ё» = «е». */
export function cityKey(city: string | null | undefined): string {
  return cityLabel(city).toLowerCase().replace(/ё/g, "е");
}

/**
 * Поиск города справочника по тексту: только если название (cityKey) совпало
 * ровно с одним городом. «Кировск» есть в двух областях — такой текст сам не
 * связывается, город выбирают из подсказок.
 */
export function uniqueCityMatcher<T extends { nameKey: string }>(cities: T[]): (text: string | null | undefined) => T | null {
  const byKey = new Map<string, T | null>();
  for (const c of cities) byKey.set(c.nameKey, byKey.has(c.nameKey) ? null : c);
  return (text) => {
    const key = cityKey(text);
    return key ? byKey.get(key) ?? null : null;
  };
}

/** Строка начального списка: [название, регион, ФИАС, широта, долгота, население]. */
export type CitySeedRow = [string, string | null, string | null, number | null, number | null, number | null];
