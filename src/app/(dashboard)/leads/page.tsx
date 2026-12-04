import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LEAD_INCLUDE, toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import { KanbanBoard } from "@/components/kanban/kanban-board";
import { TransferNotice } from "@/components/kanban/transfer-notice";
import { getStagesByManager, mergeStageColumns, stagesToColumns } from "@/lib/stages";
import type { BoardColumn, LeadDTO, ManagerOption, StageDTO } from "@/lib/types";

// Всегда рендерим на сервере (данные зависят от сессии и фильтра).
export const dynamic = "force-dynamic";

export default async function LeadsPage({
  searchParams: searchParamsPromise,
}: {
  searchParams: Promise<{ manager?: string; transferred?: string; to?: string }>;
}) {
  const searchParams = await searchParamsPromise;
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
    orderBy: [{ position: "asc" }],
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

  // Этапы. Доска одного менеджера — его этапы (их можно менять);
  // общая доска администратора — этапы всех менеджеров, объединённые по названию.
  const ownerId = isAdmin ? boardManager?.id ?? null : session.userId;
  let columns: BoardColumn[];
  let stagesByManager: Record<string, StageDTO[]>;
  if (ownerId) {
    stagesByManager = await getStagesByManager(
      isAdmin ? managers.filter((m) => m.isActive || m.id === ownerId).map((m) => m.id) : [ownerId],
    );
    stagesByManager[ownerId] ??= (await getStagesByManager([ownerId]))[ownerId];
    columns = stagesToColumns(stagesByManager[ownerId]);
  } else {
    // Сначала активные менеджеры, затем отключённые, у которых остались лиды.
    const withLeads = new Set(leads.map((l) => l.assignedManager.id));
    const ids = managers.filter((m) => m.isActive || withLeads.has(m.id)).map((m) => m.id);
    stagesByManager = await getStagesByManager(ids);
    columns = mergeStageColumns(ids.map((id) => stagesByManager[id]));
  }

  return (
    <div className="h-full">
      <KanbanBoard
        // Пересоздаём доску при смене менеджера.
        key={selectedManagerId ?? "all"}
        initialLeads={leads}
        initialColumns={columns}
        stagesByManager={stagesByManager}
        ownerId={ownerId}
        isAdmin={isAdmin}
        managers={managers}
        boardManager={boardManager}
      />
      {/* После передачи своего лида другому менеджеру. */}
      {typeof searchParams.transferred === "string" && searchParams.transferred && (
        <TransferNotice
          company={searchParams.transferred.slice(0, 200)}
          to={typeof searchParams.to === "string" ? searchParams.to.slice(0, 100) : undefined}
        />
      )}
    </div>
  );
}
