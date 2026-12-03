// Распознавание ошибок Prisma, которые возникают при одновременных действиях
// (двое создают пользователя с одним email, лид добавили в удаляемый этап…).

function codeOf(e: unknown): string | undefined {
  return typeof e === "object" && e !== null && "code" in e
    ? String((e as { code: unknown }).code)
    : undefined;
}

/** Нарушение уникальности (P2002). */
export function isUniqueViolation(e: unknown): boolean {
  return codeOf(e) === "P2002";
}

/** Нарушение внешнего ключа: на запись ещё ссылаются (P2003). */
export function isForeignKeyViolation(e: unknown): boolean {
  return codeOf(e) === "P2003";
}

/** Запись не найдена — её успели удалить (P2025). */
export function isNotFound(e: unknown): boolean {
  return codeOf(e) === "P2025";
}
