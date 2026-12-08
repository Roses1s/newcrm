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
  const [managers, dueCalls, plan]: [ManagerOption[], number, SidebarPlan] = await Promise.all([
    user.role === "ADMIN"
      ? prisma.user.findMany({
          where: { role: "MANAGER" },
          select: { id: true, name: true, isActive: true },
          orderBy: [{ isActive: "desc" }, { name: "asc" }],
        })
      : Promise.resolve([]),
    // Счётчик у «Звонков» (0.17.0): на сегодня и просроченные.
    countDueCalls(user),
    // План по марже на текущий месяц (0.19.2).
    getSidebarPlan(user),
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
