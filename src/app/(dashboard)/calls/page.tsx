import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { scopeManagerId } from "@/lib/orders-data";
import { getCalls } from "@/lib/calls-data";
import { todayKey } from "@/lib/utils";
import { ManagerFilter } from "@/components/kanban/manager-filter";
import { CallsView } from "@/components/calls/calls-view";
import type { ManagerOption } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * «Звонки» (0.17.0): лиды с датой следующего звонка по группам —
 * просрочено, сегодня, завтра, на этой неделе, позже. Менеджер видит свои
 * лиды, Admin — все (с фильтром по менеджеру).
 */
export default async function CallsPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ manager?: string }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  const isAdmin = session.role === "ADMIN";
  const managerId = scopeManagerId(session, searchParams.manager);

  const [calls, managers] = await Promise.all([
    getCalls(managerId),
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
          <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Звонки</h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "Запланированные звонки по лидам всех менеджеров — по дате следующего звонка"
              : "Ваши запланированные звонки — по дате следующего звонка"}
          </p>
        </div>
        {isAdmin && <ManagerFilter managers={managers} selectedId={managerId} basePath="/calls" />}
      </div>
      {/* key: при смене фильтра — свежий список (локальные правки сбрасываются). */}
      <CallsView key={managerId ?? "all"} initialCalls={calls} today={todayKey()} showManager={isAdmin} />
    </div>
  );
}
