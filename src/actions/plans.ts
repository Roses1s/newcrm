"use server";

// План менеджера по марже (0.19.2). Меняет только Admin: сумма действует с
// выбранного месяца и дальше, пока её не поменяют снова (запись на тот же
// месяц перезаписывается). «Вернуть стандарт» — 300 000 с этого месяца.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { parseMonthKey } from "@/lib/monthly-stats";
import { DEFAULT_PLAN, parsePlanAmount } from "@/lib/plan-core";

export async function setManagerPlan(input: {
  managerId: string;
  fromMonth: string;
  /** null — вернуть стандарт 300 000. */
  amount: number | string | null;
}): Promise<{ ok: true; amount: number } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (session.role !== "ADMIN") return { ok: false, error: "План меняет только администратор" };

  const fromMonth = parseMonthKey(typeof input?.fromMonth === "string" ? input.fromMonth : null);
  if (!fromMonth) return { ok: false, error: "Выберите месяц" };
  const amount = input.amount === null ? DEFAULT_PLAN : parsePlanAmount(input.amount);
  if (amount === null) return { ok: false, error: "Введите сумму плана — число от 0" };
  if (typeof input.managerId !== "string" || !input.managerId) return { ok: false, error: "Менеджер не найден" };

  const manager = await prisma.user.findUnique({ where: { id: input.managerId }, select: { role: true } });
  if (!manager || manager.role !== "MANAGER") return { ok: false, error: "План бывает только у менеджера" };

  await prisma.managerPlan.upsert({
    where: { managerId_fromMonth: { managerId: input.managerId, fromMonth } },
    create: { managerId: input.managerId, fromMonth, amount },
    update: { amount },
  });
  // Боковое меню (план) — в общем макете всех страниц.
  revalidatePath("/", "layout");
  return { ok: true, amount };
}
