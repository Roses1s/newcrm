import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import { KanbanBoard } from "@/components/kanban/kanban-board";
import { ManagerFilter } from "@/components/kanban/manager-filter";
import type { LeadDTO, ManagerOption } from "@/lib/types";

// Всегда рендерим на сервере (данные зависят от сессии и фильтра).
export const dynamic = "force-dynamic";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: { manager?: string };
}) {
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  const isAdmin = session.role === "ADMIN";
  // Админ может выбрать конкретного менеджера; иначе видит всех.
  const filterManagerId = isAdmin ? searchParams.manager ?? null : session.userId;

  const where =
    filterManagerId && filterManagerId !== "all"
      ? { assignedManagerId: filterManagerId }
      : {};

  const raw = (await prisma.lead.findMany({
    where,
    include: {
      assignedManager: {
        select: { id: true, name: true, email: true, role: true, avatarUrl: true },
      },
      comments: {
        include: { author: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ stage: "asc" }, { position: "asc" }],
  })) as unknown as LeadWithRelations[];

  const leads: LeadDTO[] = raw.map(toLeadDTO);

  const managers: ManagerOption[] = isAdmin
    ? await prisma.user.findMany({
        where: { role: "MANAGER" },
        select: { id: true, name: true, isActive: true },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
      })
    : [];
  const selectedManagerId =
    filterManagerId && filterManagerId !== "all" && filterManagerId !== session.userId
      ? filterManagerId
      : null;

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Лиды</h1>
          <p className="text-sm text-muted-foreground">
            Канбан-доска — перетаскивайте карточки между этапами. «/» — поиск
          </p>
        </div>
        {isAdmin && (
          <ManagerFilter managers={managers} selectedId={selectedManagerId} />
        )}
      </div>

      <div className="min-h-0 flex-1">
        <KanbanBoard
          // Пересоздаём доску при смене фильтра менеджера.
          key={selectedManagerId ?? "all"}
          initialLeads={leads}
          isAdmin={isAdmin}
          managers={managers}
          managerFilterId={isAdmin ? selectedManagerId : null}
        />
      </div>
    </div>
  );
}
