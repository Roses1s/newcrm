"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import {
  createSessionCookie,
  clearSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import type { Role } from "@/lib/types";

export async function login(
  formData: FormData,
): Promise<{ error: string } | undefined> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Укажите email и пароль" };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return { error: "Неверный email или пароль" };
  }

  await createSessionCookie({
    userId: user.id,
    role: user.role as Role,
    name: user.name,
    email: user.email,
  });

  redirect("/leads");
}

export async function logout(): Promise<void> {
  clearSessionCookie();
  redirect("/login");
}
