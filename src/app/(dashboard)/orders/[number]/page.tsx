import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Lock, Truck } from "lucide-react";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ORDER_INCLUDE, toOrderDTO, type OrderWithRelations } from "@/lib/mappers";
import { getLeadFeed } from "@/lib/lead-feed";
import { getCitySuggestions } from "@/lib/orders-data";
import { pagerAround } from "@/components/record-pager";
import { LeadChatter } from "@/components/leads/lead-chatter";
import {
  OrderCopyButton,
  OrderCreatedDate,
  OrderHeaderActions,
  OrderInfoCards,
  OrderNumberTitle,
  OrderStatusStrip,
} from "@/components/orders/order-page";

export const dynamic = "force-dynamic";

/**
 * Страница заявки (0.13) — как страница лида: шапка, слева полоса статусов и
 * карточки с полями (редактируются сразу), справа — чаттер заявки.
 * Адрес — по номеру: /orders/12. ?from=lead — назад к лиду.
 */
export default async function OrderPage({
  params: paramsPromise,
  searchParams: searchParamsPromise,
}: {
  params: Promise<{ number: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const [params, searchParams] = await Promise.all([paramsPromise, searchParamsPromise]);
  const session = await getSession();
  if (!session) redirect("/api/auth/logout");

  const number = /^\d{1,9}$/.test(params.number) ? Number(params.number) : NaN;
  if (!Number.isSafeInteger(number)) notFound();

  const raw = (await prisma.order.findUnique({
    where: { number },
    include: ORDER_INCLUDE,
  })) as unknown as OrderWithRelations | null;
  if (!raw) notFound();

  const isAdmin = session.role === "ADMIN";
  const fromLead = searchParams.from === "lead";
  const back = fromLead
    ? { href: `/leads/${raw.lead.id}`, label: raw.lead.company }
    : { href: "/orders", label: "Заявки" };

  // Заявка чужого лида: ничего не показываем.
  if (!isAdmin && raw.lead.assignedManager.id !== session.userId) {
    return <NoAccess back={fromLead ? { href: "/orders", label: "Заявки" } : back} />;
  }

  const order = toOrderDTO(raw);
  const [feed, cities, siblings] = await Promise.all([
    getLeadFeed(order.client.id, null, order.id),
    // Подсказки для пилюль городов — города из всех заявок.
    getCitySuggestions(),
    // Соседние заявки для «‹ N из M ›» (0.15.5), порядок — как в «Заявках»
    // (новые сверху): все заявки ответственного менеджера, а из карточки
    // лида — только заявки этого клиента.
    prisma.order.findMany({
      where: fromLead ? { leadId: raw.lead.id } : { lead: { assignedManagerId: raw.lead.assignedManager.id } },
      select: { number: true },
      orderBy: { number: "desc" },
    }),
  ]);
  const pager = pagerAround(
    siblings,
    siblings.findIndex((o) => o.number === order.number),
    (o) => ({ href: `/orders/${o.number}${fromLead ? "?from=lead" : ""}`, label: `№${o.number}` }),
  );

  return (
    <div className="lead-page flex flex-col gap-4" data-order-page>
      {/* Шапка */}
      <Link
        href={back.href}
        className="inline-flex w-fit max-w-full items-center gap-1 text-[0.78125rem] font-medium text-ink-3 transition-colors hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" />
        <span className="truncate">{back.label}</span>
      </Link>
      <div className="-mt-1 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[0.875rem] bg-primary-soft text-primary">
            <Truck className="h-6 w-6" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight tracking-[-0.03em]">
              Заявка <OrderNumberTitle orderId={order.id} number={order.number} fromLead={fromLead} />
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3" data-order-subtitle>
              <Link href={`/leads/${order.client.id}`} className="font-semibold text-foreground hover:text-primary" data-order-client>
                {order.client.company}
              </Link>
              <span>Менеджер: {order.manager.name}</span>
              <OrderCreatedDate orderId={order.id} createdAt={order.createdAt} />
            </div>
          </div>
        </div>
        <OrderHeaderActions orderId={order.id} number={order.number} afterDelete={back.href} pager={pager} />
      </div>

      {/* На широком экране: две колонки со своей прокруткой (как у лида). */}
      <div className="lead-layout">
        <div className="lead-main flex min-w-0 flex-col">
          <div className="lead-stagebar pb-4">
            <OrderStatusStrip orderId={order.id} status={order.status} leading={<OrderCopyButton orderId={order.id} />} />
          </div>
          <OrderInfoCards order={order} cities={cities} />
        </div>

        <LeadChatter
          leadId={order.client.id}
          orderId={order.id}
          initialItems={feed.items}
          initialHasMore={feed.hasMore}
          currentUser={{ id: session.userId, name: session.name }}
          className="lead-chatter"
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
        <h1 className="text-xl font-bold tracking-[-0.02em]">Нет доступа к заявке</h1>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Это заявка клиента другого менеджера. Открыть её может только ответственный
          менеджер или администратор.
        </p>
      </div>
      <Link href={back.href} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" />
        {back.label}
      </Link>
    </div>
  );
}
