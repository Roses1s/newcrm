// Общие помощники проверки ввода в server actions (0.19.11, код-ревью 1.3).
// Раньше InputError и очистка названий были копиями в orders/cities и
// stages/tags/refusal. Файл без зависимостей — подключается и в unit-тестах.

/**
 * Ошибка ввода: её сообщение показывается пользователю как есть.
 * Действие ловит `e instanceof InputError` и возвращает `{ ok: false, error }`;
 * остальные ошибки — сбой, их сообщение наружу не идёт.
 */
export class InputError extends Error {}

/** Схлопывает пробелы и обрезает края; не строка → "". */
export function squish(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
}

/**
 * Название (этапа, тега, причины отказа): пробелы схлопнуты, не пустое,
 * не длиннее `max`. Возвращает строку или `{ error }` с текстом для пользователя.
 */
export function cleanName(
  raw: unknown,
  rule: { max: number; empty: string; tooLong: string },
): string | { error: string } {
  const name = squish(raw);
  if (!name) return { error: rule.empty };
  if (name.length > rule.max) return { error: rule.tooLong };
  return name;
}
