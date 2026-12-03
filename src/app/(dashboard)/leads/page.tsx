import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { KanbanBoard } from "@/components/kanban/kanban-board";
import { ManagerFilter } from "@/components/kanban/manager-filter";
import type { LeadDTO, LeadStage, Role, UserSummary } from "@/lib/types";

// Всегда рендерим на сервере (данные зависят от сессии и фильтра).
export const dynamic = "force-dynamic";

// Форма, в которой приходит ответ Prisma до маппинга в LeadDTO.
type RawLead = {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  dealAmount: number | null;
  stage: string;
  position: number;
  route: string | null;
  cargoType: string | null;
  budget: string | null;
  assignedManager: UserSummary;
  comments: {
    id: string;
    text: string;
    createdAt: Date;
    author: { id: string; name: string };
  }[];
  createdAt: Date;
  updatedAt: Date;
};

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: { manager?: string };
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const isAdmin = session.role === "ADMIN";
  // Админ может выбрать конкретного менеджера; иначе видит всех.
  const filterManagerId = isAdmin
    ? searchParams.manager ?? null
    : session.userId;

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
  })) as RawLead[];

  const leads: LeadDTO[] = raw.map((l) => ({
    id: l.id,
    company: l.company,
    contactName: l.contactName,
    phone: l.phone,
    dealAmount: l.dealAmount,
    stage: l.stage as LeadStage,
    position: l.position,
    route: l.route,
    cargoType: l.cargoType,
    budget: l.budget,
    assignedManager: l.assignedManager,
    comments: l.comments.map((c) => ({
      id: c.id,
      text: c.text,
      createdAt: c.createdAt.toISOString(),
      author: c.author,
    })),
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  }));

  const managers =
    isAdmin && session.role === ("ADMIN" as Role)
      ? await prisma.user.findMany({
          where: { role: "MANAGER" },
          select: { id: true, name: true, email: true },
        })
      : [];

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Лиды</h1>
          <p className="text-sm text-muted-foreground">
            Канбан-доска — перетаскивайте карточки между этапами
          </p>
        </div>
        {isAdmin && (
          <ManagerFilter
            managers={managers as { id: string; name: string }[]}
            selectedId={filterManagerId === session.userId ? null : filterManagerId}
          />
        )}
      </div>

      <div className="min-h-0 flex-1">
        <KanbanBoard initialLeads={leads} isAdmin={isAdmin} />
      </div>
    </div>
  );
}
