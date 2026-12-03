// Порядок ленты чаттера — общий для сервера и браузера (без зависимостей от БД).

/** Новые сверху; при одинаковом времени — по id (стабильно, как курсор на сервере). */
export function compareFeedItems(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}
