import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, LayoutGrid, Lock, Package, Phone, Route, User, Wallet } from "lucide-react";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOrders } from "@/lib/orders-data";
import { computeTotals } from "@/lib/order-filters";
import { getOrderStatusMeta, getStageMeta } from "@/lib/constants";
import { formatMoney } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { OrdersView } from "@/components/orders/orders-view";
import type { LeadOption, LeadStage } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ClientPage({ params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  const lead = await prisma.lead.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      company: true,
      contactName: true,
      phone: true,
      route: true,
      cargoType: true,
      budget: true,
      stage: true,
      assignedManagerId: true,
      assignedManager: { select: { name: true } },
    },
  });
  if (!lead) notFound();
  // Чужой клиент: карточку не показываем и данные клиента не отдаём.
  if (session.role !== "ADMIN" && lead.assignedManagerId !== session.userId) {
    return <NoAccess />;
  }

  const isAdmin = session.role === "ADMIN";
  const orders = await getOrders(null, lead.id);
  const totals = computeTotals(orders);
  const activeCount = orders.filter((o) => getOrderStatusMeta(o.status).active).length;
  const stage = getStageMeta(lead.stage as LeadStage);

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
      <div>
        <Link
          href="/clients"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Все клиенты
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{lead.company}</h1>
        <p className="text-sm text-muted-foreground">
          {lead.contactName ?? "Контакт не указан"}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-3 p-4 lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Info icon={Phone} label="Телефон" value={lead.phone} />
            <Info icon={User} label="Ответственный менеджер" value={lead.assignedManager.name} />
            <Info icon={Route} label="Основной маршрут" value={lead.route} />
            <Info icon={Package} label="Тип груза" value={lead.cargoType} />
            <Info icon={Wallet} label="Бюджет" value={lead.budget} />
            <div className="flex items-start gap-2">
              <LayoutGrid className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <div className="text-xs text-muted-foreground">Этап в воронке</div>
                <Link
                  href={isAdmin ? `/leads?manager=${lead.assignedManagerId}` : "/leads"}
                  className="inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
                >
                  <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
                  {stage.label}
                </Link>
              </div>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <Stat label="Заявок" value={String(totals.count)} />
          <Stat label="В работе" value={String(activeCount)} />
          <Stat label="Оборот" value={`${formatMoney(totals.turnover)} ₽`} />
          <Stat
            label="Маржа"
            value={`${formatMoney(totals.margin)} ₽`}
            className="text-emerald-600 dark:text-emerald-400"
          />
        </div>
      </div>

      <h2 className="text-lg font-semibold">Заявки клиента</h2>
      <OrdersView
        initialOrders={orders}
        fixedLead={leadOption}
        showManager={false}
        showClient={false}
      />
    </div>
  );
}

function Info({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | null;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="break-words text-sm font-medium">{value || "—"}</div>
      </div>
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <Card className="p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-lg font-semibold ${className ?? ""}`}>{value}</div>
    </Card>
  );
}

function NoAccess() {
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
        href="/clients"
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Все клиенты
      </Link>
    </div>
  );
}
