import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  ClipboardList,
  PhoneCall,
  Lock,
  Package,
  Phone,
  Route,
  User,
  UserCircle,
  Wallet,
} from "lucide-react";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { LEAD_INCLUDE, toLeadDTO, type LeadWithRelations } from "@/lib/mappers";
import { getOrders } from "@/lib/orders-data";
import { computeTotals } from "@/lib/order-filters";
import { getOrderStatusMeta, getStageMeta } from "@/lib/constants";
import { APP_TIME_ZONE, cn, formatDate, formatDay, formatMoney } from "@/lib/utils";
import { getLeadFeed } from "@/lib/lead-feed";
import { Card } from "@/components/ui/card";
import { OrdersView } from "@/components/orders/orders-view";
import { LeadChatter } from "@/components/leads/lead-chatter";
import { LeadHeaderActions } from "@/components/leads/lead-header-actions";
import type { LeadOption, ManagerOption } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function LeadPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { from?: string };
}) {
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
  const [orders, feed, managers] = await Promise.all([
    getOrders(null, lead.id),
    getLeadFeed(lead.id),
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
  const stage = getStageMeta(lead.stage);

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
    route: lead.route,
    cargoType: lead.cargoType,
    managerName: lead.assignedManager.name,
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Шапка */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={back.href}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            {back.label}
          </Link>
          <h1 className="mt-1 break-words text-2xl font-semibold">{lead.company}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
              <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
              {stage.label}
            </span>
            <span>Ответственный: {lead.assignedManager.name}</span>
            {lead.nextCallDate && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
                  callState === "overdue" && "bg-destructive/15 text-destructive",
                  callState === "today" && "bg-amber-500/15 text-amber-700 dark:text-amber-400",
                  callState === "planned" && "bg-muted text-foreground",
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
        <LeadHeaderActions lead={lead} isAdmin={isAdmin} managers={managers} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-5">
        {/* Слева: информация о клиенте + заявки */}
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-3">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold">Информация о клиенте</h2>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Info icon={Building2} label="Компания / ФИО">
                {lead.company}
              </Info>
              <Info icon={UserCircle} label="Контактное лицо">
                {lead.contactName}
              </Info>
              <Info icon={Phone} label="Телефон">
                <a href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
                  {lead.phone}
                </a>
              </Info>
              <Info icon={User} label="Ответственный менеджер">
                {lead.assignedManager.name}
              </Info>
              <Info icon={PhoneCall} label="Дата следующего звонка">
                {lead.nextCallDate ? (
                  <span
                    className={cn(
                      callState === "overdue" && "text-destructive",
                      callState === "today" && "text-amber-600 dark:text-amber-400",
                    )}
                  >
                    {formatDay(lead.nextCallDate)}
                    {callState === "today" && " — сегодня"}
                    {callState === "overdue" && " — просрочен"}
                  </span>
                ) : null}
              </Info>
              <Info icon={Route} label="Маршрут">
                {lead.route}
              </Info>
              <Info icon={Package} label="Тип груза">
                {lead.cargoType}
              </Info>
              <Info icon={Wallet} label="Бюджет">
                {lead.budget}
              </Info>
              <Info icon={Wallet} label="Сумма сделки">
                {lead.dealAmount != null ? `${formatMoney(lead.dealAmount)} ₽` : null}
              </Info>
              <Info icon={CalendarClock} label="Создан">
                {formatDate(lead.createdAt)}
              </Info>
              <Info icon={CalendarClock} label="Изменён">
                {formatDate(lead.updatedAt)}
              </Info>
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Заявок" value={String(totals.count)} />
            <Stat label="В работе" value={String(activeCount)} />
            <Stat label="Оборот" value={`${formatMoney(totals.turnover)} ₽`} />
            <Stat
              label="Маржа"
              value={`${formatMoney(totals.margin)} ₽`}
              className={
                totals.margin < 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"
              }
            />
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <ClipboardList className="h-5 w-5 text-muted-foreground" />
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
          initialItems={feed}
          currentUser={{ id: session.userId, name: session.name }}
          className="lg:col-span-2 lg:h-[calc(100vh-9rem)] max-lg:max-h-[600px]"
        />
      </div>
    </div>
  );
}

function Info({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="break-words text-sm font-medium">{children || "—"}</div>
      </div>
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <Card className="p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`truncate text-lg font-semibold ${className ?? ""}`}>{value}</div>
    </Card>
  );
}

function NoAccess({ back }: { back: { href: string; label: string } }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Lock className="h-8 w-8" />
      </div>
      <div>
        <h1 className="text-xl font-semibold">Нет доступа к карточке клиента</h1>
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
