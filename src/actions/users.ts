"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { isUniqueViolation } from "@/lib/prisma-errors";
import { getSession, hashPassword, type SessionPayload } from "@/lib/auth";
import { audit } from "@/lib/audit";
import {
  normalizeEmail,
  validateEmail,
  validateName,
  validatePassword,
} from "@/lib/validation";
import type { ActionResult, Role, UserRow } from "@/lib/types";
import { logManagerTransfer } from "@/lib/lead-events";
import { transferLeads } from "@/lib/stages";

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

async function requireAdmin(): Promise<SessionPayload | null> {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") return null;
  return session;
}

const FORBIDDEN = { ok: false as const, error: "Доступно только администратору" };

function parseRole(role: string): Role | null {
  return role === "ADMIN" || role === "MANAGER" ? role : null;
}

/** Количество активных администраторов, кроме указанного пользователя. */
async function otherActiveAdmins(excludeId: string): Promise<number> {
  return prisma.user.count({
    where: { role: "ADMIN", isActive: true, id: { not: excludeId } },
  });
}

function revalidateUserViews() {
  revalidatePath("/users");
  revalidatePath("/leads");
}

type UserRecord = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: Date;
  _count: { assignedLeads: number };
};

function toUserRow(u: UserRecord): UserRow {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    isActive: u.isActive,
    leadsCount: u._count.assignedLeads,
    createdAt: u.createdAt.toISOString(),
  };
}

const USER_ROW_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  _count: { select: { assignedLeads: true } },
} as const;

// ---------------------------------------------------------------------------
// Действия
// ---------------------------------------------------------------------------

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
  role: string;
}): Promise<{ ok: true; user: UserRow } | { ok: false; error: string }> {
  if (!(await requireAdmin())) return FORBIDDEN;

  const name = (input.name ?? "").trim();
  const email = normalizeEmail(input.email ?? "");
  const role = parseRole(input.role);

  const error =
    validateName(name) ??
    validateEmail(email) ??
    validatePassword(input.password ?? "") ??
    (role ? null : "Выберите роль");
  if (error) return { ok: false, error };

  const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) return { ok: false, error: "Пользователь с таким email уже существует" };

  let created;
  try {
    created = await prisma.user.create({
      data: {
        name,
        email,
        role: role!,
        passwordHash: await hashPassword(input.password),
      },
      select: USER_ROW_SELECT,
    });
  } catch (e) {
    // Одновременное создание с тем же email — проверка выше могла не успеть.
    if (isUniqueViolation(e)) return { ok: false, error: "Пользователь с таким email уже существует" };
    throw e;
  }

  revalidateUserViews();
  return { ok: true, user: toUserRow(created) };
}

export async function updateUser(input: {
  id: string;
  name: string;
  email: string;
  role: string;
}): Promise<{ ok: true; user: UserRow } | { ok: false; error: string }> {
  const session = await requireAdmin();
  if (!session) return FORBIDDEN;

  const existing = await prisma.user.findUnique({
    where: { id: input.id },
    select: { id: true, role: true, isActive: true, _count: { select: { assignedLeads: true } } },
  });
  if (!existing) return { ok: false, error: "Пользователь не найден" };

  const name = (input.name ?? "").trim();
  const email = normalizeEmail(input.email ?? "");
  const role = parseRole(input.role);

  const error =
    validateName(name) ?? validateEmail(email) ?? (role ? null : "Выберите роль");
  if (error) return { ok: false, error };

  if (role !== existing.role) {
    if (existing.id === session.userId) {
      return { ok: false, error: "Нельзя изменить собственную роль" };
    }
    if (existing.role === "ADMIN" && existing.isActive && (await otherActiveAdmins(existing.id)) === 0) {
      return { ok: false, error: "Должен остаться хотя бы один активный администратор" };
    }
    if (existing.role === "MANAGER" && existing._count.assignedLeads > 0) {
      return {
        ok: false,
        error: `У менеджера ${existing._count.assignedLeads} лид(ов). Сначала передайте их другому менеджеру (кнопка «Отключить» → передача лидов) или переназначьте вручную.`,
      };
    }
  }

  const duplicate = await prisma.user.findFirst({
    where: { email, id: { not: existing.id } },
    select: { id: true },
  });
  if (duplicate) return { ok: false, error: "Пользователь с таким email уже существует" };

  let updated;
  try {
    updated = await prisma.user.update({
      where: { id: existing.id },
      data: { name, email, role: role! },
      select: USER_ROW_SELECT,
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: "Пользователь с таким email уже существует" };
    throw e;
  }

  revalidateUserViews();
  return { ok: true, user: toUserRow(updated) };
}

/** Админ задаёт пользователю новый пароль. Все его сессии завершаются. */
export async function resetUserPassword(input: {
  id: string;
  password: string;
}): Promise<ActionResult> {
  const session = await requireAdmin();
  if (!session) return FORBIDDEN;
  if (input.id === session.userId) {
    return { ok: false, error: "Свой пароль меняйте в профиле" };
  }

  const passwordError = validatePassword(input.password ?? "");
  if (passwordError) return { ok: false, error: passwordError };

  const exists = await prisma.user.findUnique({ where: { id: input.id }, select: { id: true } });
  if (!exists) return { ok: false, error: "Пользователь не найден" };

  await prisma.user.update({
    where: { id: input.id },
    data: {
      passwordHash: await hashPassword(input.password),
      sessionVersion: { increment: 1 },
    },
  });
  return { ok: true };
}

/**
 * Включение / отключение учётной записи.
 * При отключении можно передать все лиды пользователя другому активному менеджеру.
 */
export async function setUserActive(input: {
  id: string;
  active: boolean;
  transferToId?: string | null;
}): Promise<{ ok: true; user: UserRow; transferred: number } | { ok: false; error: string }> {
  const session = await requireAdmin();
  if (!session) return FORBIDDEN;

  const existing = await prisma.user.findUnique({
    where: { id: input.id },
    select: { id: true, name: true, role: true, isActive: true },
  });
  if (!existing) return { ok: false, error: "Пользователь не найден" };

  let transferred = 0;
  let transferToName = "";

  if (!input.active) {
    if (existing.id === session.userId) {
      return { ok: false, error: "Нельзя отключить собственную учётную запись" };
    }
    if (existing.role === "ADMIN" && (await otherActiveAdmins(existing.id)) === 0) {
      return { ok: false, error: "Должен остаться хотя бы один активный администратор" };
    }

    if (input.transferToId) {
      if (input.transferToId === existing.id) {
        return { ok: false, error: "Выберите другого менеджера для передачи лидов" };
      }
      const target = await prisma.user.findUnique({
        where: { id: input.transferToId },
        select: { name: true, role: true, isActive: true },
      });
      if (!target || target.role !== "MANAGER" || !target.isActive) {
        return { ok: false, error: "Лиды можно передать только активному менеджеру" };
      }
      transferToName = target.name;
    }

    const transferToId = input.transferToId;
    transferred = await prisma.$transaction(async (tx) => {
      let count = 0;
      if (transferToId) {
        // Этап каждого лида подбирается в воронке нового менеджера.
        const moved = await transferLeads(tx, existing.id, transferToId);
        count = moved.length;
        await logManagerTransfer(tx, session.userId, moved, existing.name, transferToName);
      }
      // Отключаем и завершаем все активные сессии пользователя.
      await tx.user.update({
        where: { id: existing.id },
        data: { isActive: false, sessionVersion: { increment: 1 } },
      });
      return count;
    });
  } else {
    await prisma.user.update({ where: { id: existing.id }, data: { isActive: true } });
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: existing.id },
    select: USER_ROW_SELECT,
  });

  revalidateUserViews();
  return { ok: true, user: toUserRow(user), transferred };
}

/**
 * Удаление менеджера (только Admin). Необратимо.
 * - лиды (вместе с их заявками) обязательно передаются другому активному менеджеру;
 * - комментарии и заявки, созданные сотрудником, остаются: в них сохраняется
 *   его имя («Имя (удалён)»);
 * - для защиты от случайного удаления нужно подтвердить имя сотрудника.
 */
export async function deleteUser(input: {
  id: string;
  transferToId?: string | null;
  confirmName: string;
}): Promise<{ ok: true; transferred: number; transferToId: string | null } | { ok: false; error: string }> {
  const session = await requireAdmin();
  if (!session) return FORBIDDEN;

  const existing = await prisma.user.findUnique({
    where: { id: typeof input?.id === "string" ? input.id : "" },
    select: { id: true, name: true, role: true, _count: { select: { assignedLeads: true } } },
  });
  if (!existing) return { ok: false, error: "Пользователь не найден" };
  if (existing.id === session.userId) {
    return { ok: false, error: "Нельзя удалить собственную учётную запись" };
  }
  if (existing.role !== "MANAGER") {
    return {
      ok: false,
      error: "Удалить можно только менеджера. Сначала смените роль на «Менеджер».",
    };
  }
  const typed = typeof input.confirmName === "string" ? input.confirmName.trim() : "";
  if (typed.toLowerCase() !== existing.name.trim().toLowerCase()) {
    return { ok: false, error: "Для подтверждения введите имя сотрудника точно как в списке" };
  }

  const leadsCount = existing._count.assignedLeads;
  let transferToId: string | null = null;
  let transferToName = "";
  if (leadsCount > 0) {
    if (!input.transferToId) {
      return { ok: false, error: `Выберите, кому передать лиды сотрудника (${leadsCount})` };
    }
    if (input.transferToId === existing.id) {
      return { ok: false, error: "Выберите другого менеджера для передачи лидов" };
    }
    const target = await prisma.user.findUnique({
      where: { id: input.transferToId },
      select: { name: true, role: true, isActive: true },
    });
    if (!target || target.role !== "MANAGER" || !target.isActive) {
      return { ok: false, error: "Лиды можно передать только активному менеджеру" };
    }
    transferToId = input.transferToId;
    transferToName = target.name;
  }

  const transferred = await prisma.$transaction(async (tx) => {
    let count = 0;
    if (transferToId) {
      const moved = await transferLeads(tx, existing.id, transferToId);
      count = moved.length;
      await logManagerTransfer(tx, session.userId, moved, `${existing.name} (удалён)`, transferToName);
    }
    // Сохраняем имя автора — после удаления связь обнулится (onDelete: SetNull).
    await tx.comment.updateMany({
      where: { authorId: existing.id },
      data: { authorName: existing.name },
    });
    await tx.order.updateMany({
      where: { createdById: existing.id },
      data: { createdByName: existing.name },
    });
    await tx.leadEvent.updateMany({
      where: { authorId: existing.id },
      data: { authorName: existing.name },
    });
    await tx.attachment.updateMany({
      where: { uploadedById: existing.id },
      data: { uploadedByName: existing.name },
    });
    await tx.user.delete({ where: { id: existing.id } });
    return count;
  });

  await audit("удалён сотрудник", { id: existing.id, name: existing.name, role: existing.role, leadsTo: transferToId, leads: transferred });
  revalidateUserViews();
  revalidatePath("/orders");
  revalidatePath("/clients");
  return { ok: true, transferred, transferToId };
}
