import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LEAD_INCLUDE, toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import { KanbanBoard } from "@/components/kanban/kanban-board";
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
    include: LEAD_INCLUDE,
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
  const boardManager = isAdmin
    ? managers.find((m) => m.id === selectedManagerId) ?? null
    : null;
  // Неизвестный/удалённый менеджер в ссылке — показываем все доски.
  if (isAdmin && selectedManagerId && !boardManager) redirect("/leads");

  return (
    <div className="h-full">
      <KanbanBoard
        // Пересоздаём доску при смене менеджера.
        key={selectedManagerId ?? "all"}
        initialLeads={leads}
        isAdmin={isAdmin}
        managers={managers}
        boardManager={boardManager}
      />
    </div>
  );
}
