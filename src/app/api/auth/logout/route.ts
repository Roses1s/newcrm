import { NextResponse } from "next/server";
import { getSession, revokeCurrentSession, SESSION_COOKIE } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Сброс cookie сессии и переход на страницу входа.
 * Используется, когда cookie формально валидна, но сессия отозвана
 * (пароль сменён, пользователь отключён), — иначе middleware вернул бы
 * пользователя со страницы входа обратно на /leads.
 * Если токен ещё действует, он тоже отзывается — как при обычном выходе.
 *
 * 0.19.10: переход с чужого сайта (заголовок браузера Sec-Fetch-Site —
 * cross-site / same-site) не завершает ДЕЙСТВУЮЩУЮ сессию: иначе любая
 * страница в интернете могла бы незаметно разлогинить пользователя ссылкой
 * или картинкой. Такой запрос просто уходит на доску. Недействительную
 * cookie чистим всегда — в т. ч. когда на страницу CRM пришли по внешней
 * ссылке, а сессия уже отозвана (иначе /login ↔ /leads по кругу).
 * Заголовка нет (старый браузер) или «none» (адрес набран вручную) — как раньше.
 */
export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    const active = await getSession().catch(() => null);
    if (active) return new NextResponse(null, { status: 303, headers: { Location: "/leads" } });
  }
  await revokeCurrentSession().catch((e) => console.error("Ошибка отзыва сессии:", e));
  // Относительный Location — чтобы не зависеть от хоста/протокола за Nginx.
  const res = new NextResponse(null, {
    status: 303,
    headers: { Location: "/login" },
  });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
