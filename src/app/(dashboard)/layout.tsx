import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Sidebar } from "@/components/sidebar";
import { PAGE_MAX_WIDTH, SIDEBAR_COOKIE } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Header } from "@/components/header";
import { BoardSearchProvider } from "@/components/board-search";
import type { ManagerOption } from "@/lib/types";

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
  const managers: ManagerOption[] =
    user.role === "ADMIN"
      ? await prisma.user.findMany({
          where: { role: "MANAGER" },
          select: { id: true, name: true, isActive: true },
          orderBy: [{ isActive: "desc" }, { name: "asc" }],
        })
      : [];

  return (
    <BoardSearchProvider managers={managers}>
      <div className="flex min-h-screen">
        <Sidebar user={user} initialCollapsed={sidebarCollapsed} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header user={user} />
          <main className={cn("w-full flex-1 overflow-hidden p-4 md:p-6", PAGE_MAX_WIDTH)}>{children}</main>
        </div>
      </div>
    </BoardSearchProvider>
  );
}
