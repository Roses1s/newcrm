import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Building2, ClipboardList, Lock, PhoneCall } from "lucide-react";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LEAD_INCLUDE, toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import { getOrders } from "@/lib/orders-data";
import { computeTotals } from "@/lib/order-filters";
import { getOrderStatusMeta } from "@/lib/constants";
import { APP_TIME_ZONE, cn, formatDay, formatMoney } from "@/lib/utils";
import { ensureManagerStages } from "@/lib/stages";
import { getLeadFeed } from "@/lib/lead-feed";
import { Card } from "@/components/ui/card";
import { OrdersView } from "@/components/orders/orders-view";
import { LeadChatter } from "@/components/leads/lead-chatter";
import {
  LeadHeaderActions,
  LeadPriorityControl,
  LeadStageStrip,
} from "@/components/leads/lead-header-actions";
import { UserAvatar } from "@/components/user-avatar";
import { LeadInfoCard } from "@/components/leads/lead-info-card";
import type { LeadOption, ManagerOption } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function LeadPage({
  params: paramsPromise,
  searchParams: searchParamsPromise,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const [params, searchParams] = await Promise.all([paramsPromise, searchParamsPromise]);
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  const raw = (await prisma.lead.findUnique({
    where: { id: params.id },
    include: LEAD_INCLUDE,
  })) as unknown as LeadWithRelations | null;
  if (!raw) notFound();

  const isAdmin = session.role === "ADMIN";
  const back =
    searchParams.from === "clients"
      ? { href: "/clients", label: "Клиенты" }
      : { href: "/leads", label: "Лиды" };

  // Чужой лид: ничего о клиенте не показываем.
  if (!isAdmin && raw.assignedManager.id !== session.userId) {
    return <NoAccess back={back} />;
  }

  const lead = toLeadDTO(raw);
  const [orders, feed, managers, stages] = await Promise.all([
    getOrders(null, lead.id),
    getLeadFeed(lead.id),
    isAdmin
      ? (prisma.user.findMany({
          where: { role: "MANAGER", isActive: true },
          select: { id: true, name: true, isActive: true },
          orderBy: { name: "asc" },
        }) as Promise<ManagerOption[]>)
      : Promise.resolve([] as ManagerOption[]),
    // Этапы ответственного менеджера (у каждого менеджера свои).
    ensureManagerStages(prisma, lead.assignedManager.id),
  ]);

  const totals = computeTotals(orders);
  const activeCount = orders.filter((o) => getOrderStatusMeta(o.status).active).length;

  // Дата следующего звонка: сегодня — жёлтая, просрочена — красная.
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });
  const callState = !lead.nextCallDate
    ? null
    : lead.nextCallDate < today
      ? "overdue"
      : lead.nextCallDate === today
        ? "today"
        : "planned";

  const leadOption: LeadOption = {
    id: lead.id,
    company: lead.company,
    contactName: lead.contactName,
    phone: lead.phone,
    managerName: lead.assignedManager.name,
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Шапка */}
      <Link
        href={back.href}
        className="inline-flex w-fit items-center gap-1 text-[0.78125rem] font-medium text-ink-3 transition-colors hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        {back.label}
      </Link>
      <div className="-mt-1 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <div className="grid h-[3.25rem] w-[3.25rem] shrink-0 place-items-center rounded-[0.875rem] bg-primary-soft text-primary">
            <Building2 className="h-6 w-6" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold leading-tight tracking-[-0.03em]">{lead.company}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-xs text-ink-3">
            <LeadPriorityControl leadId={lead.id} priority={lead.priority} />
            <span className="inline-flex items-center gap-1.5">
              <UserAvatar name={lead.assignedManager.name} size="sm" />
              {lead.assignedManager.name}
            </span>
            {lead.nextCallDate && (
              <span
                className={cn(
                  "inline-flex h-[1.625rem] items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold",
                  callState === "overdue" && "bg-destructive-soft text-destructive",
                  callState === "today" && "bg-warn-soft text-warn",
                  callState === "planned" && "bg-info-soft text-info",
                )}
              >
                <PhoneCall className="h-3 w-3" />
                Звонок: {formatDay(lead.nextCallDate)}
                {callState === "today" && " (сегодня)"}
                {callState === "overdue" && " (просрочен)"}
              </span>
            )}
          </div>
          </div>
        </div>
        <LeadHeaderActions lead={lead} />
      </div>

      <LeadStageStrip lead={lead} stages={stages} />

      <div className="grid items-start gap-4 lg:grid-cols-5">
        {/* Слева: информация о клиенте + заявки */}
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-3">
          <LeadInfoCard lead={lead} isAdmin={isAdmin} managers={managers} />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Заявок" value={String(totals.count)} />
            <Stat label="В работе" value={String(activeCount)} />
            <Stat label="Оборот" value={`${formatMoney(totals.turnover)} ₽`} />
            <Stat
              label="Маржа"
              value={`${formatMoney(totals.margin)} ₽`}
              className={totals.margin < 0 ? "text-destructive" : "text-money"}
            />
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-[0.9375rem] font-bold tracking-[-0.01em]">
              <ClipboardList className="h-[1.125rem] w-[1.125rem] text-primary" />
              Заявки клиента
            </h2>
            <OrdersView
              initialOrders={orders}
              fixedLead={leadOption}
              showManager={false}
              showClient={false}
              compact
            />
          </section>
        </div>

        {/* Справа: чаттер */}
        <LeadChatter
          leadId={lead.id}
          initialItems={feed.items}
          initialHasMore={feed.hasMore}
          currentUser={{ id: session.userId, name: session.name }}
          isAdmin={isAdmin}
          className="lg:col-span-2 lg:h-[calc(100vh-9rem)] max-lg:max-h-[37.5rem]"
        />
      </div>
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <Card className="relative overflow-hidden px-4 py-3 shadow-xs">
      <div className="text-[0.625rem] font-semibold uppercase tracking-[0.08em] text-ink-3">{label}</div>
      <div className={`mt-1 truncate text-lg font-bold tracking-[-0.02em] tabular-nums ${className ?? ""}`}>{value}</div>
    </Card>
  );
}

function NoAccess({ back }: { back: { href: string; label: string } }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-[1.125rem] bg-primary-soft text-primary">
        <Lock className="h-8 w-8" />
      </div>
      <div>
        <h1 className="text-xl font-bold tracking-[-0.02em]">Нет доступа к карточке клиента</h1>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Это клиент другого менеджера. Открыть его может только ответственный менеджер
          или администратор.
        </p>
      </div>
      <Link
        href={back.href}
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        {back.label}
      </Link>
    </div>
  );
}
