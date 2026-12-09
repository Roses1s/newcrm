import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Sidebar } from "@/components/sidebar";
import { SIDEBAR_COOKIE } from "@/lib/constants";
import { Header } from "@/components/header";
import { countDueCalls } from "@/lib/calls-data";
import { getSidebarPlan } from "@/lib/plan-data";
import { BoardSearchProvider } from "@/components/board-search";
import type { ManagerOption, SidebarPlan } from "@/lib/types";

/**
 * Второстепенные данные меню (поиск менеджеров, счётчик звонков, план):
 * их сбой не должен ронять всю CRM (0.19.5) — пишем в лог и показываем
 * меню без них.
 */
function soft<T>(label: string, promise: Promise<T>, fallback: T): Promise<T> {
  return promise.catch((e) => {
    console.error(`Меню: не удалось загрузить «${label}»:`, e);
    return fallback;
  });
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  // Сессия отозвана (смена пароля / отключение) — сбрасываем cookie.
  if (!user) redirect("/api/auth/logout");

  // По умолчанию меню узкое (0.14.3); развёрнутое — если пользователь его раскрыл.
  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value !== "open";

  // Админ может открыть доску менеджера, набрав его имя в поиске.
  const [managers, dueCalls, plan]: [ManagerOption[], number, SidebarPlan | null] = await Promise.all([
    user.role === "ADMIN"
      ? soft<ManagerOption[]>("менеджеры", prisma.user.findMany({
          where: { role: "MANAGER" },
          select: { id: true, name: true, isActive: true },
          orderBy: [{ isActive: "desc" }, { name: "asc" }],
        }), [])
      : Promise.resolve([]),
    // Счётчик у «Звонков» (0.17.0): на сегодня и просроченные.
    soft("звонки", countDueCalls(user), 0),
    // План по марже на текущий месяц (0.19.2).
    soft<SidebarPlan | null>("план", getSidebarPlan(user), null),
  ]);

  return (
    <BoardSearchProvider managers={managers}>
      <div className="flex min-h-screen">
        <Sidebar user={user} initialCollapsed={sidebarCollapsed} dueCalls={dueCalls} plan={plan} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header user={user} dueCalls={dueCalls} plan={plan} />
          <main className="flex-1 overflow-hidden p-4 md:p-6">{children}</main>
        </div>
      </div>
    </BoardSearchProvider>
  );
}
