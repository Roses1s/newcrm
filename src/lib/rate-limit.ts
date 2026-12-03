// Ограничение неудачных попыток входа (защита от подбора пароля).
// Счётчики хранятся в памяти процесса: приложение работает в одном
// контейнере, после перезапуска счётчики обнуляются — это допустимо.
import "server-only";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/** Окно подсчёта неудачных попыток. */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Неудачных попыток для пары «IP + email» за окно. */
export const LOGIN_MAX_PER_ACCOUNT = 5;
/** Неудачных попыток с одного IP за окно (любые email). */
export const LOGIN_MAX_PER_IP = 20;

function sweep(now: number) {
  if (buckets.size < 5000) return;
  for (const [key, b] of buckets) if (b.resetAt <= now) buckets.delete(key);
}

function current(key: string, now: number): Bucket | null {
  const b = buckets.get(key);
  if (!b) return null;
  if (b.resetAt <= now) {
    buckets.delete(key);
    return null;
  }
  return b;
}

/** Сколько миллисекунд ещё действует блокировка (0 — не заблокировано). */
export function blockedFor(key: string, limit: number, now = Date.now()): number {
  const b = current(key, now);
  return b && b.count >= limit ? b.resetAt - now : 0;
}

/** Учесть неудачную попытку. */
export function registerFailure(key: string, windowMs: number, now = Date.now()): void {
  sweep(now);
  const b = current(key, now);
  if (b) b.count += 1;
  else buckets.set(key, { count: 1, resetAt: now + windowMs });
}

/** Сбросить счётчик (успешный вход). */
export function resetFailures(key: string): void {
  buckets.delete(key);
}

/** Только для тестов. */
export function _resetAllBuckets(): void {
  buckets.clear();
}
