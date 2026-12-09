"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import {
  createSessionCookie,
  clearSessionCookie,
  hashPassword,
  needsRehash,
  revokeCurrentSession,
  verifyDummyPassword,
  verifyPassword,
} from "@/lib/auth";
import {
  LOGIN_MAX_PER_ACCOUNT,
  LOGIN_MAX_PER_EMAIL,
  LOGIN_MAX_PER_IP,
  LOGIN_WINDOW_MS,
  blockedFor,
  registerFailure,
  resetFailures,
} from "@/lib/rate-limit";

/** IP клиента: Nginx передаёт его в X-Real-IP / X-Forwarded-For. */
async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-real-ip")?.trim() ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function minutes(ms: number): number {
  return Math.max(1, Math.ceil(ms / 60_000));
}

export async function login(
  formData: FormData,
): Promise<{ error: string } | undefined> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(formData.get("password") ?? "").slice(0, 200);

  if (!email || !password) {
    return { error: "Укажите email и пароль" };
  }

  // Защита от подбора: после серии неудачных попыток вход временно закрыт
  // (пароль при этом даже не проверяется — не тратим CPU на bcrypt).
  const ip = await clientIp();
  const ipKey = `ip:${ip}`;
  const accountKey = `acc:${ip}|${email}`;
  // Один email со всех IP (0.19.5): подбор с множества адресов.
  const emailKey = `email:${email}`;
  const wait = Math.max(
    blockedFor(ipKey, LOGIN_MAX_PER_IP),
    blockedFor(accountKey, LOGIN_MAX_PER_ACCOUNT),
    blockedFor(emailKey, LOGIN_MAX_PER_EMAIL),
  );
  if (wait > 0) {
    return {
      error: `Слишком много неудачных попыток входа. Попробуйте через ${minutes(wait)} мин.`,
    };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  // Для несуществующего email тоже считаем bcrypt — чтобы по времени ответа
  // нельзя было узнать, есть ли такой пользователь.
  const ok = user
    ? await verifyPassword(password, user.passwordHash)
    : await verifyDummyPassword(password);
  if (!user || !ok) {
    registerFailure(ipKey, LOGIN_WINDOW_MS);
    registerFailure(accountKey, LOGIN_WINDOW_MS);
    registerFailure(emailKey, LOGIN_WINDOW_MS);
    return { error: "Неверный email или пароль" };
  }
  if (!user.isActive) {
    return { error: "Учётная запись отключена. Обратитесь к администратору." };
  }

  resetFailures(accountKey);
  resetFailures(emailKey);
  // Хэш старой стоимости (до 0.19.5) — пересчитываем, пока пароль известен.
  // Сбой не мешает войти.
  if (needsRehash(user.passwordHash)) {
    try {
      await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
    } catch (e) {
      console.error("Не удалось обновить хэш пароля:", e);
    }
  }
  await createSessionCookie({ userId: user.id, sv: user.sessionVersion });

  redirect("/leads");
}

export async function logout(): Promise<void> {
  try {
    await revokeCurrentSession();
  } catch (e) {
    // Не мешаем выйти, даже если БД недоступна: cookie всё равно удаляем.
    console.error("Не удалось отозвать сессию:", e);
  }
  await clearSessionCookie();
  redirect("/login");
}
