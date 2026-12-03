// Вызов server action из браузера с защитой от сбоев.
// Если сервер недоступен (нет интернета, перезапуск при обновлении) или
// произошла непредвиденная ошибка, промис server action отклоняется — без
// обработки интерфейс остался бы в «оптимистичном» состоянии без сообщения.
// safe(action)(...) вместо этого возвращает { ok: false, error }.

import { isRedirectError } from "next/dist/client/components/redirect-error";

export const ACTION_FAILED =
  "Не удалось связаться с сервером — изменения не сохранены. Проверьте интернет и повторите.";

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
      return { ok: false, error: ACTION_FAILED } as R;
    }
  };
}
