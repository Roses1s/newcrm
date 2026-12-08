import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ClipboardList, Lock } from "lucide-react";
import { CompanyLogoEditor } from "@/components/leads/company-logo";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LEAD_INCLUDE, toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import { getOrders } from "@/lib/orders-data";
import { computeTotals } from "@/lib/order-filters";
import { getOrderStatusMeta } from "@/lib/constants";
import { formatMoney } from "@/lib/utils";
import { ensureManagerStages } from "@/lib/stages";
import { getLeadFeed } from "@/lib/lead-feed";
import { Card } from "@/components/ui/card";
import { OrdersView } from "@/components/orders/orders-view";
import { pagerAround } from "@/components/record-pager";
import { LeadChatter } from "@/components/leads/lead-chatter";
import {
  LeadHeaderActions,
  LeadStageStrip,
  type LeadPager,
} from "@/components/leads/lead-header-actions";
import { LeadInfoCard } from "@/components/leads/lead-info-card";
import { LostRibbon } from "@/components/refusal/lost-ribbon";
import { TakeLeadActions } from "@/components/refusal/take-lead";
import { CompanyLogo } from "@/components/leads/company-logo";
import { edoLabel } from "@/lib/constants";
import { formatDate } from "@/lib/utils";
import { isBoardLead, type LeadDTO, type LeadOption, type ManagerOption, type StageDTO, type TagDTO } from "@/lib/types";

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

  const dto = toLeadDTO(raw);
  // Лид в отказе (0.19.1): открыть может любой — только чтение, пока кто-то
  // не нажмёт «Взять себе».
  if (!isBoardLead(dto)) {
    return <RefusedLead lead={dto} isAdmin={isAdmin} back={back} currentUser={{ id: session.userId, name: session.name }} />;
  }
  // Чужой лид: ничего о клиенте не показываем.
  if (!isAdmin && dto.assignedManager.id !== session.userId) {
    return <NoAccess back={back} />;
  }

  const lead = dto;
  const [orders, feed, managers, stages, allTags, boardLeads, accountantRows] = await Promise.all([
    getOrders(null, lead.id),
    getLeadFeed(lead.id),
    // Активные менеджеры — кому можно передать лид (админ или ответственный).
    prisma.user.findMany({
      where: { role: "MANAGER", isActive: true },
      select: { id: true, name: true, isActive: true },
      orderBy: { name: "asc" },
    }) as Promise<ManagerOption[]>,
    // Этапы ответственного менеджера (у каждого менеджера свои).
    ensureManagerStages(prisma, lead.assignedManager.id),
    // Набор тегов ответственного менеджера.
    prisma.tag.findMany({
      where: { ownerId: lead.assignedManager.id },
      select: { id: true, name: true, color: true },
      orderBy: [{ createdAt: "asc" }, { name: "asc" }],
    }) as Promise<TagDTO[]>,
    // Лиды доски ответственного — для кнопок «‹ N из M ›».
    prisma.lead.findMany({
      where: { assignedManagerId: lead.assignedManager.id },
      select: { id: true, company: true, stageId: true, position: true },
    }),
    // Подсказки для поля «Бухгалтер» — из лидов того же менеджера.
    prisma.lead.findMany({
      where: { assignedManagerId: lead.assignedManager.id, accountant: { not: null } },
      select: { accountant: true },
      distinct: ["accountant"],
      orderBy: { accountant: "asc" },
      take: 50,
    }),
  ]);
  const accountants = accountantRows.map((r) => r.accountant).filter((a): a is string => !!a);
  const pager = buildPager(lead.id, boardLeads, stages, searchParams.from === "clients" ? "?from=clients" : "");

  const totals = computeTotals(orders);
  const activeCount = orders.filter((o) => getOrderStatusMeta(o.status).active).length;

  const leadOption: LeadOption = {
    id: lead.id,
    company: lead.company,
    contactName: lead.contactName,
    phone: lead.phone,
    managerName: lead.assignedManager.name,
  };

  return (
    <div className="lead-page flex flex-col gap-4">
      {/* Шапка */}
      <Link
        href={back.href}
        className="inline-flex w-fit items-center gap-1 text-[0.78125rem] font-medium text-ink-3 transition-colors hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        {back.label}
      </Link>
      <div className="-mt-1 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <CompanyLogoEditor leadId={lead.id} url={lead.logoUrl} />
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold leading-tight tracking-[-0.03em]">{lead.company}</h1>
            {/* Под названием — только ИНН. */}
            <div className="mt-1 font-mono text-xs tabular-nums text-ink-3" data-lead-subtitle>
              ИНН {lead.inn || "—"}
            </div>
          </div>
        </div>
        <LeadHeaderActions lead={lead} pager={pager} />
      </div>

      {/* На широком экране: две колонки со своей прокруткой, между ними — линия. */}
      <div className="lead-layout">
        {/* Слева: этапы (закреплены), карточка «Клиент», итоги, заявки */}
        <div className="lead-main flex min-w-0 flex-col">
          <div className="lead-stagebar pb-4">
            <LeadStageStrip lead={lead} stages={stages} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
          <LeadInfoCard lead={lead} isAdmin={isAdmin} managers={managers} allTags={allTags} accountants={accountants} />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Заявок" value={String(totals.count)} />
            <Stat label="В работе" value={String(activeCount)} />
            <Stat label="Оборот" value={`${formatMoney(totals.turnover)} ₽`} />
            {/* Маржа клиента — итог «по месяцам», как в реестре (0.16.0, computeTotals) */}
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
              userId={session.userId}
              initialOrders={orders}
              fixedLead={leadOption}
              showManager={false}
              showClient={false}
              compact
            />
          </section>
          </div>
        </div>

        {/* Справа: чаттер */}
        <LeadChatter
          leadId={lead.id}
          initialItems={feed.items}
          initialHasMore={feed.hasMore}
          currentUser={{ id: session.userId, name: session.name }}
          className="lead-chatter"
        />
      </div>
    </div>
  );
}

/** Место лида на доске: колонки по порядку этапов, внутри — по позиции. */
function buildPager(
  leadId: string,
  leads: { id: string; company: string; stageId: string | null; position: number }[],
  stages: StageDTO[],
  query: string,
): LeadPager | null {
  const order = new Map(stages.map((s, i) => [s.id, i]));
  const sorted = [...leads].sort(
    (a, b) =>
      (order.get(a.stageId ?? "") ?? stages.length) - (order.get(b.stageId ?? "") ?? stages.length) ||
      a.position - b.position ||
      a.id.localeCompare(b.id),
  );
  return pagerAround(sorted, sorted.findIndex((l) => l.id === leadId), (l) => ({ href: `/leads/${l.id}${query}`, label: l.company }));
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <Card className="relative overflow-hidden px-4 py-3 shadow-xs">
      <div className="text-[0.625rem] font-semibold uppercase tracking-[0.08em] text-ink-3">{label}</div>
      <div className={`mt-1 truncate text-lg font-bold tracking-[-0.02em] tabular-nums ${className ?? ""}`}>{value}</div>
    </Card>
  );
}

/**
 * Карточка лида в отказе (0.19.1) — только чтение, для всех: лента
 * «ПРОИГРЫШ», причина, комментарий, кто и когда; реквизиты; чаттер без поля
 * ввода. Заявки и суммы — только Admin. Менеджер — «Взять себе», Admin —
 * назначает менеджеру.
 */
async function RefusedLead({
  lead,
  isAdmin,
  back,
  currentUser,
}: {
  lead: LeadDTO;
  isAdmin: boolean;
  back: { href: string; label: string };
  currentUser: { id: string; name: string };
}) {
  const [feed, orders, managers] = await Promise.all([
    getLeadFeed(lead.id),
    isAdmin ? getOrders(null, lead.id) : Promise.resolve([]),
    isAdmin
      ? (prisma.user.findMany({
          where: { role: "MANAGER", isActive: true },
          select: { id: true, name: true, isActive: true },
          orderBy: { name: "asc" },
        }) as Promise<ManagerOption[]>)
      : Promise.resolve([] as ManagerOption[]),
  ]);
  const totals = computeTotals(orders);
  const activeCount = orders.filter((o) => getOrderStatusMeta(o.status).active).length;
  const r = lead.refusal;
  const rows: [string, string | null][] = [
    ["Компания", lead.company],
    ["ИНН", lead.inn],
    ["Контакт", lead.contactName],
    ["Телефон", lead.phone],
    ["E-mail", lead.email],
    ["Теги", lead.tags.map((t) => t.name).join(", ") || null],
    ["Продавец", null],
    ["Оператор ЭДО", edoLabel(lead.edoOperator)],
    ["Бухгалтер", lead.accountant],
  ];

  return (
    <div className="lead-page flex flex-col gap-4" data-refused-lead>
      <Link
        href={back.href}
        className="inline-flex w-fit items-center gap-1 text-[0.78125rem] font-medium text-ink-3 transition-colors hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        {back.label}
      </Link>
      <div className="-mt-1 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <CompanyLogo url={lead.logoUrl} />
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold leading-tight tracking-[-0.03em]">{lead.company}</h1>
            <div className="mt-1 font-mono text-xs tabular-nums text-ink-3" data-lead-subtitle>
              ИНН {lead.inn || "—"}
            </div>
          </div>
        </div>
        <TakeLeadActions leadId={lead.id} isAdmin={isAdmin} managers={managers} />
      </div>

      <div className="lead-layout">
        <div className="lead-main flex min-w-0 flex-col">
          <div className="flex min-w-0 flex-col gap-4">
            <Card className="relative overflow-hidden" data-lead-card>
              <LostRibbon />
              <div className="px-5 pb-1.5 pt-4 pr-24">
                <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">Клиент</h2>
                <p className="mt-0.5 text-xs text-ink-3">Лид в отказе — только просмотр, пока его не возьмут.</p>
              </div>
              {r && (
                <div className="mx-5 my-2 rounded-lg bg-destructive-soft px-3 py-2 text-[0.8125rem] text-destructive" data-refusal-info>
                  <div>
                    <b className="font-semibold">Отказ: {r.reason}</b>
                    {" — "}
                    {r.byName ?? "сотрудник"}, {formatDate(r.at)}
                  </div>
                  {r.comment && <div className="mt-0.5 whitespace-pre-wrap break-words text-foreground">«{r.comment}»</div>}
                </div>
              )}
              <div className="px-5 pb-3">
                {rows.map(([label, value]) => (
                  <div key={label} className="flex min-h-[2.5rem] items-center gap-3 border-b py-[0.1875rem] last:border-b-0" data-row={label}>
                    <span className="w-[9.5rem] shrink-0 text-[0.75rem] text-ink-3">{label}</span>
                    <span className="min-w-0 flex-1 break-words px-2 text-[0.8125rem] font-semibold">{value || "—"}</span>
                  </div>
                ))}
              </div>
            </Card>

            {isAdmin && (
              <>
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
                    userId={currentUser.id}
                    initialOrders={orders}
                    showManager={false}
                    showClient={false}
                    compact
                  />
                </section>
              </>
            )}
          </div>
        </div>

        <LeadChatter
          leadId={lead.id}
          initialItems={feed.items}
          initialHasMore={feed.hasMore}
          currentUser={currentUser}
          className="lead-chatter"
          readOnly
        />
      </div>
    </div>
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
