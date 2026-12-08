"use client";

import { useEffect, useMemo, useState } from "react";
import { CREATE_ORDER_EVENT } from "@/lib/save-state";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBoardSearch } from "@/components/board-search";
import { ORDER_STATUSES } from "@/lib/constants";
import { routeSummary } from "@/lib/order-stops";
import {
  computeTotals,
  createOrderMatcher,
  matchesStatus,
  type StatusFilter,
} from "@/lib/order-filters";
import { cn, formatDateShort, formatMoney, orderMargin } from "@/lib/utils";
import type { LeadOption, OrderDTO } from "@/lib/types";
import { OrderFormDialog } from "./order-form-dialog";
import { OrderStatusBadge } from "./order-status-badge";

type FormState = { open: false } | { open: true };

/** Склонение: 1 заявка, 2 заявки, 5 заявок. */
function ordersWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "заявка";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "заявки";
  return "заявок";
}

export function OrdersView({
  userId,
  initialOrders,
  leadOptions,
  fixedLead,
  showClient = true,
  compact = false,
}: {
  /** Текущий пользователь (черновики формы новой заявки, 0.15.6). */
  userId: string;
  initialOrders: OrderDTO[];
  /** Лиды для выбора при создании заявки (раздел «Заявки»). */
  leadOptions?: LeadOption[];
  /** Карточка клиента: новая заявка создаётся сразу для этого лида. */
  fixedLead?: LeadOption;
  /** Не используется с 0.14 (колонка «Продавец» видна всем). */
  showManager?: boolean;
  showClient?: boolean;
  /** Компактный вид (страница лида): только таблица — без фильтров и кнопки. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [orders, setOrders] = useState(initialOrders);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [form, setForm] = useState<FormState>({ open: false });
  // Поиск — в шапке (0.14); в компактном виде (страница лида) не применяется.
  const { query: headerQuery } = useBoardSearch();
  const query = compact ? "" : headerQuery;

  useEffect(() => setOrders(initialOrders), [initialOrders]);

  // Заявка открывается отдельной страницей (0.13); со страницы лида — с возвратом к лиду.
  const orderHref = (o: OrderDTO) => `/orders/${o.number}${fixedLead ? "?from=lead" : ""}`;

  // Кнопка «Создать заявку» у полосы этапов на странице лида.
  useEffect(() => {
    if (!fixedLead) return;
    const open = () => setForm({ open: true });
    window.addEventListener(CREATE_ORDER_EVENT, open);
    return () => window.removeEventListener(CREATE_ORDER_EVENT, open);
  }, [fixedLead]);

  // Поиск без статуса — для счётчиков на кнопках статусов.
  const baseFiltered = useMemo(() => {
    const match = createOrderMatcher({ query });
    return orders.filter(match);
  }, [orders, query]);

  const visible = useMemo(
    () => baseFiltered.filter((o) => matchesStatus(o, status)),
    [baseFiltered, status],
  );

  const totals = useMemo(() => computeTotals(visible), [visible]);
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: baseFiltered.length, active: 0 };
    for (const o of baseFiltered) {
      counts[o.status] = (counts[o.status] ?? 0) + 1;
      if (matchesStatus(o, "active")) counts.active++;
    }
    return counts;
  }, [baseFiltered]);

  // Новая заявка — сразу открываем её страницу (остальные поля, файлы).
  function handleSaved(order: OrderDTO) {
    setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
    setForm({ open: false });
    router.push(orderHref(order));
  }

  const canCreate = !!fixedLead || (leadOptions?.length ?? 0) > 0;
  const filtered = query.trim() !== "" || status !== "all";

  const statusButtons: { value: StatusFilter; label: string }[] = [
    { value: "all", label: "Все" },
    { value: "active", label: "В работе" },
    ...ORDER_STATUSES.map((s) => ({ value: s.value as StatusFilter, label: s.label })),
  ];
  const cols = showClient ? 9 : 8;

  return (
    <div className="flex flex-col gap-3">
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Статусы */}
          <div className="flex flex-wrap gap-1.5" data-order-status-filter>
            {statusButtons.map((b) => {
              const count = statusCounts[b.value] ?? 0;
              const isActive = status === b.value;
              return (
                <button
                  key={b.value}
                  type="button"
                  onClick={() => setStatus(b.value)}
                  className={cn(
                    "inline-flex h-[2.125rem] items-center rounded-full border bg-card px-3.5 text-[0.78125rem] font-semibold transition-colors",
                    isActive
                      ? "border-transparent bg-primary-soft text-primary-ink"
                      : "text-muted-foreground shadow-xs hover:border-line-strong hover:text-foreground",
                  )}
                >
                  {b.label}
                  <span className={cn("ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 font-mono text-[0.65625rem] font-medium", isActive ? "bg-card/70" : "bg-secondary")}>{count}</span>
                </button>
              );
            })}
          </div>
          <Button
            onClick={() => setForm({ open: true })}
            disabled={!canCreate}
            title={canCreate ? undefined : "Сначала создайте лида на доске «Лиды»"}
          >
            <Plus className="h-4 w-4" />
            Новая заявка
          </Button>
        </div>
      )}

      {/* Таблица */}
      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-[0.875rem] border border-dashed border-line-strong bg-card/60 py-16 text-center">
          <ClipboardList className="h-8 w-8 text-primary/70" />
          <p className="text-sm font-medium">
            {orders.length === 0 ? "Заявок пока нет" : "Ничего не найдено"}
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            {orders.length === 0
              ? compact
                ? "Нажмите «Создать заявку» над карточкой клиента."
                : "Откройте лида на доске и нажмите «Создать заявку» — или кнопку «Новая заявка» выше."
              : "Измените поиск в шапке или фильтр статуса."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
          <table className="w-full min-w-[62.5rem] text-[0.8125rem] tabular-nums" data-orders-table>
            <thead className="border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3">
              <tr>
                <th className="px-3.5 py-3 font-semibold">Номер</th>
                <th className="px-3.5 py-3 font-semibold">Дата создания</th>
                <th className="px-3.5 py-3 font-semibold">Продавец</th>
                {showClient && <th className="px-3.5 py-3 font-semibold">Клиент</th>}
                <th className="px-3.5 py-3 font-semibold">Маршрут</th>
                <th className="px-3.5 py-3 font-semibold">Перевозчик</th>
                <th className="px-3.5 py-3 font-semibold">Статус</th>
                <th className="px-3.5 py-3 text-right font-semibold">Маржа</th>
                <th className="px-3.5 py-3 text-right font-semibold">Всего</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((o) => {
                const margin = orderMargin(o);
                const route = routeSummary(o);
                return (
                  <tr
                    key={o.id}
                    onClick={() => router.push(orderHref(o))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") router.push(orderHref(o));
                    }}
                    tabIndex={0}
                    data-order-row={o.number}
                    className="cursor-pointer border-b align-middle transition-colors hover:bg-surface-hover focus:bg-surface-hover focus:outline-none"
                  >
                    <td className="whitespace-nowrap px-3.5 py-3 font-mono font-semibold">
                      <Link href={orderHref(o)} onClick={(e) => e.stopPropagation()} className="hover:text-primary" tabIndex={-1}>
                        №{o.number}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3 font-mono text-xs text-muted-foreground" suppressHydrationWarning>
                      {formatDateShort(o.createdAt)}
                    </td>
                    <td className="max-w-[10rem] truncate px-3.5 py-3 text-muted-foreground">{o.manager?.name ?? "—"}</td>
                    {showClient && (
                      <td className="max-w-[13rem] truncate px-3.5 py-3 font-medium">{o.client.company}</td>
                    )}
                    <td data-order-row-route className="max-w-[16rem] px-3.5 py-3">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate" title={`${route.from} → ${route.to}`}>
                          {route.from} <span className="text-ink-3">→</span> {route.to}
                        </span>
                        {route.extra > 0 && (
                          <span
                            data-order-row-route-extra
                            title={`Ещё точек маршрута: ${route.extra}`}
                            className="shrink-0 rounded-full border bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-muted-foreground"
                          >
                            +{route.extra}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="max-w-[13rem] truncate px-3.5 py-3">{o.carrierName ?? <span className="text-ink-4">—</span>}</td>
                    <td className="px-3.5 py-3">
                      <OrderStatusBadge status={o.status} />
                    </td>
                    <td
                      data-order-row-margin
                      className={cn(
                        "whitespace-nowrap px-3.5 py-3 text-right font-mono font-medium",
                        margin == null ? "text-ink-4" : margin < 0 ? "text-destructive" : "text-money",
                      )}
                    >
                      {margin != null ? `${formatMoney(margin)} ₽` : "—"}
                    </td>
                    <td data-order-row-total className="whitespace-nowrap px-3.5 py-3 text-right font-mono font-semibold">
                      {o.clientRate != null ? `${formatMoney(o.clientRate)} ₽` : <span className="font-normal text-ink-4">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {/* Итоги — внизу таблицы (0.14); маржа — «по месяцам», как в реестре (0.16.0, computeTotals) */}
            <tfoot data-orders-totals>
              <tr className="bg-surface-2/60 text-muted-foreground">
                <td colSpan={cols - 2} className="px-3.5 py-3 text-xs">
                  Итого: <span className="font-semibold text-foreground">{totals.count}</span> {ordersWord(totals.count)}
                  {filtered ? ` из ${orders.length}` : ""}
                </td>
                <td
                  data-orders-total-margin
                  className={cn("whitespace-nowrap px-3.5 py-3 text-right font-mono font-semibold", totals.margin < 0 && "text-destructive")}
                >
                  {formatMoney(totals.margin)} ₽
                </td>
                <td data-orders-total-sum className="whitespace-nowrap px-3.5 py-3 text-right font-mono font-semibold">
                  {formatMoney(totals.turnover)} ₽
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <OrderFormDialog
        open={form.open}
        userId={userId}
        lead={fixedLead}
        leadOptions={leadOptions}
        onSaved={handleSaved}
        onCancel={() => setForm({ open: false })}
      />
    </div>
  );
}
