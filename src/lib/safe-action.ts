// Вызов server action из браузера с защитой от сбоев.
// Если сервер недоступен (нет интернета, перезапуск при обновлении) или
// произошла непредвиденная ошибка, промис server action отклоняется — без
// обработки интерфейс остался бы в «оптимистичном» состоянии без сообщения.
// safe(action)(...) вместо этого возвращает { ok: false, error }.

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { unstable_isUnrecognizedActionError } from "next/navigation";

export const ACTION_FAILED =
  "Не удалось связаться с сервером — изменения не сохранены. Проверьте интернет и повторите.";

/**
 * Страница открыта в старой версии сайта (после обновления сервера её
 * действия сервер уже не знает, 0.15.6).
 */
export const ACTION_STALE = "Сайт обновился — обновите страницу (F5) и повторите.";

/** Ошибка «Server Action … was not found on the server» (старая страница). */
export function isStaleActionError(e: unknown): boolean {
  if (unstable_isUnrecognizedActionError(e)) return true;
  const err = e as { name?: unknown; message?: unknown } | null;
  return (
    !!err &&
    (err.name === "UnrecognizedActionError" ||
      (typeof err.message === "string" && /Server Action .* was not found on the server/.test(err.message)))
  );
}

export function safe<A extends unknown[], R>(
  action: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args: A) => {
    try {
      return await action(...args);
    } catch (e) {
      // redirect() из server action — это не ошибка, Next обработает его сам.
      if (isRedirectError(e)) throw e;
      console.error(e);
      return { ok: false, error: isStaleActionError(e) ? ACTION_STALE : ACTION_FAILED } as R;
    }
  };
}
