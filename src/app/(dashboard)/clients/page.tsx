import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getClients } from "@/lib/orders-data";
import { ManagerFilter } from "@/components/kanban/manager-filter";
import { ClientsTable } from "@/components/clients/clients-table";
import type { ManagerOption } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ClientsPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ manager?: string }>;
}) {
  const searchParams = await searchParamsPromise;
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  const isAdmin = session.role === "ADMIN";
  // Фильтр по менеджеру — только у Admin. Менеджер видит всю базу (чужие — без деталей).
  const managerId =
    isAdmin && searchParams.manager && searchParams.manager !== "all"
      ? searchParams.manager
      : null;

  const [clients, managers] = await Promise.all([
    getClients(session, managerId),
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
          <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Клиенты</h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "Все клиенты CRM — с заявками и без"
              : "Все клиенты CRM. Открыть карточку можно только своего клиента"}
          </p>
        </div>
        {isAdmin && (
          <ManagerFilter managers={managers} selectedId={managerId} basePath="/clients" />
        )}
      </div>

      <ClientsTable key={managerId ?? "all"} clients={clients} isAdmin={isAdmin} />
    </div>
  );
}
