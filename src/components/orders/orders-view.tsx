"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CREATE_ORDER_EVENT } from "@/lib/save-state";
import { useRouter } from "next/navigation";
import { ClipboardList, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ORDER_STATUSES } from "@/lib/constants";
import {
  EMPTY_ORDER_FILTERS,
  computeTotals,
  createOrderMatcher,
  hasActiveOrderFilters,
  matchesStatus,
  type OrderFilters,
  type StatusFilter,
} from "@/lib/order-filters";
import { cn, formatDay, formatMoney, orderMargin } from "@/lib/utils";
import type { LeadOption, OrderDTO } from "@/lib/types";
import { OrderDetailsDialog } from "./order-details-dialog";
import { OrderFormDialog } from "./order-form-dialog";
import { OrderStatusBadge } from "./order-status-badge";

type FormState =
  | { open: false }
  | { open: true; mode: "create" }
  | { open: true; mode: "edit"; order: OrderDTO };

export function OrdersView({
  initialOrders,
  leadOptions,
  fixedLead,
  showManager,
  showClient = true,
  openId,
  compact = false,
}: {
  initialOrders: OrderDTO[];
  /** Лиды для выбора при создании заявки (раздел «Заявки»). */
  leadOptions?: LeadOption[];
  /** Карточка клиента: новая заявка создаётся сразу для этого лида. */
  fixedLead?: LeadOption;
  showManager: boolean;
  showClient?: boolean;
  /** Открыть заявку при загрузке страницы (?open=…). */
  openId?: string;
  /** Компактный вид (страница лида): только таблица — без поиска, фильтров, кнопки и итогов. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [orders, setOrders] = useState(initialOrders);
  const [filters, setFilters] = useState<OrderFilters>(EMPTY_ORDER_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(
    openId && initialOrders.some((o) => o.id === openId) ? openId : null,
  );
  const [form, setForm] = useState<FormState>({ open: false });
  const editReturnRef = useRef<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => orders.find((o) => o.id === selectedId) ?? null,
    [orders, selectedId],
  );

  // Кнопка «Создать заявку» у полосы этапов на странице лида.
  useEffect(() => {
    if (!fixedLead) return;
    const open = () => setForm({ open: true, mode: "create" });
    window.addEventListener(CREATE_ORDER_EVENT, open);
    return () => window.removeEventListener(CREATE_ORDER_EVENT, open);
  }, [fixedLead]);

  // «/» — переход к поиску (в компактном виде поиска нет).
  useEffect(() => {
    if (compact) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing =
        t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compact]);

  // Фильтры без статуса — для счётчиков на кнопках статусов.
  const baseFiltered = useMemo(() => {
    const match = createOrderMatcher(filters);
    return orders.filter(match);
  }, [orders, filters]);

  const visible = useMemo(
    () => baseFiltered.filter((o) => matchesStatus(o, filters.status)),
    [baseFiltered, filters.status],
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

  function upsert(order: OrderDTO) {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === order.id);
      return exists ? prev.map((o) => (o.id === order.id ? order : o)) : [order, ...prev];
    });
    // Обновляем серверные части страницы (итоги в карточке клиента и т.п.).
    router.refresh();
  }

  function handleSaved(order: OrderDTO) {
    upsert(order);
    setForm({ open: false });
    editReturnRef.current = null;
    setSelectedId(order.id);
  }

  function handleCancel() {
    setForm({ open: false });
    if (editReturnRef.current) setSelectedId(editReturnRef.current);
    editReturnRef.current = null;
  }

  function openEdit(order: OrderDTO) {
    editReturnRef.current = order.id;
    setSelectedId(null);
    setForm({ open: true, mode: "edit", order });
  }

  const canCreate = !!fixedLead || (leadOptions?.length ?? 0) > 0;
  const active = hasActiveOrderFilters(filters);

  const statusButtons: { value: StatusFilter; label: string }[] = [
    { value: "all", label: "Все" },
    { value: "active", label: "В работе" },
    ...ORDER_STATUSES.map((s) => ({ value: s.value as StatusFilter, label: s.label })),
  ];

  return (
    <div className="flex flex-col gap-3">
      {!compact && (
      <>
      {/* Панель: поиск, даты, создание */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
            <Input
              ref={searchRef}
              value={filters.query}
              onChange={(e) => setFilters({ ...filters, query: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Escape") setFilters({ ...filters, query: "" });
              }}
              placeholder="Поиск: №, клиент, адрес, водитель…"
              aria-label="Поиск заявок"
              className="rounded-full pl-10 pr-9 shadow-xs"
            />
            {filters.query && (
              <button
                type="button"
                onClick={() => setFilters({ ...filters, query: "" })}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-3 hover:text-foreground"
                aria-label="Очистить поиск"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-muted-foreground">Загрузка:</span>
            <Input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })}
              aria-label="Дата загрузки с"
              className="w-36"
            />
            <span className="text-muted-foreground">—</span>
            <Input
              type="date"
              value={filters.dateTo}
              onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })}
              aria-label="Дата загрузки по"
              className="w-36"
            />
          </div>
          {active && (
            <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_ORDER_FILTERS)}>
              <X className="h-4 w-4" />
              Сбросить
            </Button>
          )}
        </div>
        <Button
          onClick={() => setForm({ open: true, mode: "create" })}
          disabled={!canCreate}
          title={canCreate ? undefined : "Сначала создайте лида на доске «Лиды»"}
        >
          <Plus className="h-4 w-4" />
          Новая заявка
        </Button>
      </div>

      {/* Статусы */}
      <div className="flex flex-wrap gap-1.5">
        {statusButtons.map((b) => {
          const count = statusCounts[b.value] ?? 0;
          const isActive = filters.status === b.value;
          return (
            <button
              key={b.value}
              type="button"
              onClick={() => setFilters({ ...filters, status: b.value })}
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
      </>
      )}

      {/* Итоги */}
      {!compact && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span className="rounded-full border bg-card px-3.5 py-1.5 shadow-xs">
            Заявок: <span className="font-medium text-foreground">{totals.count}</span>
            {active || filters.status !== "all" ? ` из ${orders.length}` : ""}
          </span>
          <span className="rounded-full border bg-card px-3.5 py-1.5 shadow-xs">
            Оборот: <span className="font-semibold text-foreground">{formatMoney(totals.turnover)} ₽</span>
          </span>
          <span className="rounded-full border bg-card px-3.5 py-1.5 shadow-xs">
            Маржа:{" "}
            <span
              className={cn(
                "font-semibold",
                totals.margin < 0 ? "text-destructive" : "text-money",
              )}
            >
              {formatMoney(totals.margin)} ₽
            </span>
          </span>
          <span className="hidden px-1 text-xs lg:inline">отменённые не учитываются · «/» — поиск</span>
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
              : "Измените поиск или фильтры."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
          <table className="w-full min-w-[56.25rem] text-[0.8125rem] tabular-nums">
            <thead className="border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3">
              <tr>
                <th className="px-3.5 py-3 font-semibold">№</th>
                <th className="px-3.5 py-3 font-semibold">Статус</th>
                {showClient && <th className="px-3.5 py-3 font-semibold">Клиент</th>}
                <th className="px-3.5 py-3 font-semibold">Маршрут</th>
                <th className="px-3.5 py-3 font-semibold">Загрузка</th>
                <th className="px-3.5 py-3 font-semibold">Груз / ТС</th>
                <th className="px-3.5 py-3 text-right font-semibold">Ставка клиента</th>
                <th className="px-3.5 py-3 text-right font-semibold">Маржа</th>
                {showManager && <th className="px-3.5 py-3 font-semibold">Менеджер</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((o) => {
                const margin = orderMargin(o);
                const cancelled = o.status === "CANCELLED";
                return (
                  <tr
                    key={o.id}
                    onClick={() => setSelectedId(o.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setSelectedId(o.id);
                    }}
                    tabIndex={0}
                    className={cn(
                      "cursor-pointer border-b align-top transition-colors last:border-0 hover:bg-surface-hover focus:bg-surface-hover focus:outline-none",
                      cancelled && "text-muted-foreground",
                    )}
                  >
                    <td className="whitespace-nowrap px-3.5 py-3 font-mono font-semibold">№{o.number}</td>
                    <td className="px-3.5 py-3">
                      <OrderStatusBadge status={o.status} />
                    </td>
                    {showClient && (
                      <td className="max-w-[12.5rem] px-3.5 py-3">
                        <div className="truncate font-medium">{o.client.company}</div>
                        <div className="truncate text-xs text-muted-foreground">{o.client.phone}</div>
                      </td>
                    )}
                    <td className="max-w-[16.25rem] px-3.5 py-3">
                      <div className="truncate">{o.loadingAddress}</div>
                      <div className="truncate text-xs text-muted-foreground">→ {o.unloadingAddress}</div>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3">{formatDay(o.loadingDate)}</td>
                    <td className="max-w-[11.25rem] px-3.5 py-3">
                      <div className="truncate">{o.cargo ?? "—"}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {[
                          o.weightTons != null ? `${o.weightTons} т` : null,
                          o.vehicleType,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td className={cn("whitespace-nowrap px-3.5 py-3 text-right", cancelled && "line-through")}>
                      {o.clientRate != null ? `${formatMoney(o.clientRate)} ₽` : "—"}
                    </td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-3.5 py-3 text-right font-medium",
                        cancelled
                          ? "line-through"
                          : margin == null
                            ? "text-muted-foreground"
                            : margin < 0
                              ? "text-destructive"
                              : "text-money",
                      )}
                    >
                      {margin != null ? `${formatMoney(margin)} ₽` : "—"}
                    </td>
                    {showManager && (
                      <td className="whitespace-nowrap px-3.5 py-3 text-muted-foreground">
                        {o.manager.name}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <OrderDetailsDialog
        order={selected}
        showClientLink={showClient}
        onClose={() => setSelectedId(null)}
        onEdit={openEdit}
        onChanged={upsert}
        onDeleted={(id) => {
          setSelectedId(null);
          setOrders((prev) => prev.filter((o) => o.id !== id));
          router.refresh();
        }}
      />

      <OrderFormDialog
        open={form.open}
        mode={form.open ? form.mode : "create"}
        order={form.open && form.mode === "edit" ? form.order : undefined}
        lead={fixedLead}
        leadOptions={leadOptions}
        onSaved={handleSaved}
        onCancel={handleCancel}
      />
    </div>
  );
}
