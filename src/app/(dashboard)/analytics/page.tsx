import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getMonthlyStats, scopeManagerId } from "@/lib/orders-data";
import { ManagerFilter } from "@/components/kanban/manager-filter";
import { MonthlyTable } from "@/components/analytics/monthly-table";
import type { ManagerOption } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Аналитика (0.16.0): итоги по месяцам — как листы месяцев в рабочем
 * реестре. Менеджер видит свои заявки, Admin — все (с фильтром по менеджеру).
 */
export default async function AnalyticsPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ manager?: string }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  const isAdmin = session.role === "ADMIN";
  const managerId = scopeManagerId(session, searchParams.manager);

  const [rows, managers] = await Promise.all([
    getMonthlyStats(managerId),
    isAdmin
      ? (prisma.user.findMany({
          where: { role: "MANAGER" },
          select: { id: true, name: true, isActive: true },
          orderBy: [{ isActive: "desc" }, { name: "asc" }],
        }) as Promise<ManagerOption[]>)
      : Promise.resolve([] as ManagerOption[]),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Аналитика</h1>
          <p className="text-sm text-muted-foreground">
            Итоги по месяцам (по дате заявки) — как в реестре: маржа каждого месяца округляется до копеек,
            итог — сумма месяцев
          </p>
        </div>
        {isAdmin && <ManagerFilter managers={managers} selectedId={managerId} basePath="/analytics" />}
      </div>
      <MonthlyTable rows={rows} managerId={isAdmin ? managerId : null} />
    </div>
  );
}
