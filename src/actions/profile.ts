"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import {
  createSessionCookie,
  getSession,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";
import { validateName, validatePassword } from "@/lib/validation";
import type { ActionResult } from "@/lib/types";

/** Изменение собственного имени. */
export async function updateProfile(input: { name: string }): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const name = (input.name ?? "").trim();
  const nameError = validateName(name);
  if (nameError) return { ok: false, error: nameError };

  await prisma.user.update({ where: { id: session.userId }, data: { name } });

  // Имя показывается в меню профиля, на карточках лидов и в чаттере.
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Смена собственного пароля. Все остальные сессии пользователя
 * (другие браузеры/устройства) становятся недействительными,
 * текущая — продолжает работать.
 */
export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { passwordHash: true },
  });
  if (!user) return { ok: false, error: "Пользователь не найден" };

  if (!(await verifyPassword(input.currentPassword ?? "", user.passwordHash))) {
    return { ok: false, error: "Текущий пароль указан неверно" };
  }

  const newPassword = input.newPassword ?? "";
  const passwordError = validatePassword(newPassword);
  if (passwordError) return { ok: false, error: passwordError };
  if (newPassword === input.currentPassword) {
    return { ok: false, error: "Новый пароль должен отличаться от текущего" };
  }

  const updated = await prisma.user.update({
    where: { id: session.userId },
    data: {
      passwordHash: await hashPassword(newPassword),
      sessionVersion: { increment: 1 },
    },
    select: { sessionVersion: true },
  });

  // Перевыпускаем cookie текущей сессии с новой версией.
  await createSessionCookie({ userId: session.userId, sv: updated.sessionVersion });
  return { ok: true };
}
