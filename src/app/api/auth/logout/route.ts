import { NextResponse } from "next/server";
import { revokeCurrentSession, SESSION_COOKIE } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Сброс cookie сессии и переход на страницу входа.
 * Используется, когда cookie формально валидна, но сессия отозвана
 * (пароль сменён, пользователь отключён), — иначе middleware вернул бы
 * пользователя со страницы входа обратно на /leads.
 * Если токен ещё действует, он тоже отзывается — как при обычном выходе.
 */
export async function GET() {
  await revokeCurrentSession().catch((e) => console.error("Ошибка отзыва сессии:", e));
  // Относительный Location — чтобы не зависеть от хоста/протокола за Nginx.
  const res = new NextResponse(null, {
    status: 303,
    headers: { Location: "/login" },
  });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
