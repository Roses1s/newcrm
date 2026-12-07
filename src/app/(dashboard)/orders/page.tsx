import Link from "next/link";
import { redirect } from "next/navigation";
import { X } from "lucide-react";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLeadOptions, getOrders, scopeManagerId } from "@/lib/orders-data";
import { ManagerFilter } from "@/components/kanban/manager-filter";
import { OrdersView } from "@/components/orders/orders-view";
import { monthKeyOf } from "@/lib/order-money";
import { monthLabel, parseMonthKey } from "@/lib/monthly-stats";
import type { ManagerOption } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function OrdersPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ manager?: string; open?: string; month?: string }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  // Старые ссылки «?open=<id>» — на страницу заявки (0.13).
  if (searchParams.open) {
    const o = await prisma.order.findUnique({ where: { id: searchParams.open }, select: { number: true } });
    if (o) redirect(`/orders/${o.number}`);
  }

  const isAdmin = session.role === "ADMIN";
  const managerId = scopeManagerId(session, searchParams.manager);

  // Месяц из «Аналитики» (0.16.0): «?month=2026-12» — заявки этого месяца (по дате заявки).
  const month = parseMonthKey(searchParams.month);

  const [allOrders, leadOptions, managers] = await Promise.all([
    getOrders(managerId),
    getLeadOptions(managerId),
    isAdmin
      ? (prisma.user.findMany({
          where: { role: "MANAGER" },
          select: { id: true, name: true, isActive: true },
          orderBy: [{ isActive: "desc" }, { name: "asc" }],
        }) as Promise<ManagerOption[]>)
      : Promise.resolve([] as ManagerOption[]),
  ]);
  const orders = month ? allOrders.filter((o) => monthKeyOf(o.createdAt) === month) : allOrders;
  const resetHref = `/orders${isAdmin && managerId ? `?manager=${encodeURIComponent(managerId)}` : ""}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Заявки</h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "Заявки на перевозку всех менеджеров"
              : "Ваши заявки на перевозку — по лидам, за которые вы отвечаете"}
          </p>
        </div>
        {isAdmin && (
          <ManagerFilter managers={managers} selectedId={managerId} basePath="/orders" />
        )}
      </div>

      {month && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-orders-month={month}>
          <span className="inline-flex items-center gap-2 rounded-full border bg-primary/10 px-3.5 py-1.5 font-medium text-primary">
            Месяц: {monthLabel(month)}
            <Link href={resetHref} aria-label="Показать все месяцы" title="Показать все месяцы" className="grid h-4 w-4 place-items-center rounded-full hover:bg-primary/15">
              <X className="h-3.5 w-3.5" />
            </Link>
          </span>
          <Link href={`/analytics${isAdmin && managerId ? `?manager=${encodeURIComponent(managerId)}` : ""}`} className="text-muted-foreground hover:text-primary hover:underline">
            ← К аналитике
          </Link>
        </div>
      )}

      <OrdersView
        userId={session.userId}
        key={`${managerId ?? "all"}:${month ?? "all"}`}
        initialOrders={orders}
        leadOptions={leadOptions}
        showManager={isAdmin && !managerId}
      />
    </div>
  );
}
