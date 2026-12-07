import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLeadOptions, getOrders, scopeManagerId } from "@/lib/orders-data";
import { ManagerFilter } from "@/components/kanban/manager-filter";
import { OrdersView } from "@/components/orders/orders-view";
import type { ManagerOption } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function OrdersPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ manager?: string; open?: string }>;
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

  const [orders, leadOptions, managers] = await Promise.all([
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

      <OrdersView
        userId={session.userId}
        key={managerId ?? "all"}
        initialOrders={orders}
        leadOptions={leadOptions}
        showManager={isAdmin && !managerId}
      />
    </div>
  );
}
