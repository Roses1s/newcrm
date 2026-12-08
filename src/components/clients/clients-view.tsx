"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutGrid, List, Lock, Users } from "lucide-react";
import { useBoardSearch } from "@/components/board-search";
import { cn, formatMoney } from "@/lib/utils";
import type { ClientRow } from "@/lib/types";
import { mergeMonthlyMargins, monthlyFromStrings, monthlyMarginTotal } from "@/lib/order-money";
import { ClientsTable } from "@/components/clients/clients-table";
import { ClientTiles } from "@/components/clients/client-tiles";

type Scope = "all" | "mine" | "withOrders" | "refused";
/** Вид раздела (0.16.1): плитки — всегда по умолчанию, выбор не запоминается. */
type View = "tiles" | "list";

/** «Мои» — свои клиенты (клиенты в отказе открываются всем, но они ничьи). */
function isMine(c: ClientRow): boolean {
  return c.canOpen && c.refusal === null;
}

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Раздел «Клиенты»: фильтры, итоги, поиск из шапки и переключатель вида
 * «Плитки / Список» (0.16.1). Оба вида показывают один и тот же отфильтрованный
 * список в одном порядке; каждое открытие страницы — плитки.
 */
export function ClientsView({
  clients,
  isAdmin,
}: {
  clients: ClientRow[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  // Поиск — поле в шапке (0.14).
  const { query } = useBoardSearch();
  const [scope, setScope] = useState<Scope>("all");
  const [view, setView] = useState<View>("tiles");

  const mineCount = useMemo(() => clients.filter(isMine).length, [clients]);
  const refusedCount = useMemo(() => clients.filter((c) => c.refusal !== null).length, [clients]);
  const withOrdersCount = useMemo(
    () => clients.filter((c) => (c.ordersCount ?? 0) > 0).length,
    [clients],
  );

  const visible = useMemo(() => {
    let list = clients;
    if (scope === "mine") list = list.filter(isMine);
    if (scope === "refused") list = list.filter((c) => c.refusal !== null);
    if (scope === "withOrders") list = list.filter((c) => (c.ordersCount ?? 0) > 0);

    const q = query.trim().toLowerCase();
    if (!q) return list;
    const words = q.split(/\s+/);
    const qDigits = digits(q);
    return list.filter((c) => {
      // Цифры (от 3) — по телефону и ИНН (0.16.1).
      if (qDigits.length >= 3 && c.phone && digits(c.phone).includes(qDigits)) return true;
      if (qDigits.length >= 3 && c.inn?.includes(qDigits)) return true;
      const hay = [c.company, c.contactName, c.phone, c.manager?.name, c.refusal?.reason]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [clients, query, scope]);

  // Итоги (только в виде «Список») — по своим клиентам (по чужим сумм нет).
  // Итог маржи — по правилу реестра «по месяцам» (0.16.0): точные маржи всех
  // показанных клиентов складываются по месяцам, каждый месяц округляется.
  const totals = useMemo(
    () => ({
      ...visible.reduce(
        (acc, c) => ({
          orders: acc.orders + (c.ordersCount ?? 0),
          turnover: acc.turnover + (c.turnover ?? 0),
        }),
        { orders: 0, turnover: 0 },
      ),
      margin: monthlyMarginTotal(mergeMonthlyMargins(visible.map((c) => monthlyFromStrings(c.marginByMonth)))),
    }),
    [visible],
  );

  function open(c: ClientRow) {
    if (c.canOpen) router.push(`/leads/${c.id}?from=clients`);
  }

  const scopes: { value: Scope; label: string; count: number }[] = [
    { value: "all", label: "Все клиенты", count: clients.length },
    ...(isAdmin ? [] : [{ value: "mine" as Scope, label: "Мои", count: mineCount }]),
    { value: "withOrders", label: "С заявками", count: withOrdersCount },
    // Отказы (0.19.1): лиды без менеджера — любой может открыть и взять себе.
    { value: "refused", label: "Отказы", count: refusedCount },
  ];

  const views: { value: View; label: string; icon: typeof List }[] = [
    { value: "tiles", label: "Плитки", icon: LayoutGrid },
    { value: "list", label: "Список", icon: List },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-wrap gap-1.5">
          {scopes.map((s) => {
            const active = scope === s.value;
            return (
              <button
                key={s.value}
                type="button"
                data-clients-scope={s.value}
                onClick={() => setScope(s.value)}
                className={cn(
                  "inline-flex h-[2.125rem] items-center rounded-full border bg-card px-3.5 text-[0.78125rem] font-semibold transition-colors",
                  active
                    ? "border-transparent bg-primary-soft text-primary-ink"
                    : "text-muted-foreground shadow-xs hover:border-line-strong hover:text-foreground",
                )}
              >
                {s.label}
                <span className={cn("ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 font-mono text-[0.65625rem] font-medium", active ? "bg-card/70" : "bg-secondary")}>{s.count}</span>
              </button>
            );
          })}
        </div>

        {/* Переключатель вида (0.16.1) — справа. */}
        <div
          role="group"
          aria-label="Вид списка клиентов"
          data-clients-view-switch
          className="ml-auto inline-flex h-[2.125rem] items-center gap-0.5 rounded-full border bg-card p-0.5 shadow-xs"
        >
          {views.map((v) => {
            const active = view === v.value;
            const Icon = v.icon;
            return (
              <button
                key={v.value}
                type="button"
                onClick={() => setView(v.value)}
                aria-pressed={active}
                aria-label={v.label}
                title={v.label}
                data-view-option={v.value}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-full px-3 text-[0.78125rem] font-semibold transition-colors",
                  active ? "bg-primary-soft text-primary-ink" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
                <span className="hidden sm:inline">{v.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Итоги (число, заявки, оборот, маржа) — только в виде «Список» (0.16.2). */}
      {(view === "list" || !isAdmin) && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {view === "list" && (
            <>
              <span className="rounded-full border bg-card px-3.5 py-1.5 shadow-xs">
                Показано: <span className="font-medium text-foreground">{visible.length}</span> из{" "}
                {clients.length}
              </span>
              <span className="rounded-full border bg-card px-3.5 py-1.5 shadow-xs">
                Заявок: <span className="font-medium text-foreground">{totals.orders}</span>
              </span>
              <span className="rounded-full border bg-card px-3.5 py-1.5 shadow-xs">
                Оборот: <span className="font-semibold text-foreground">{formatMoney(totals.turnover)} ₽</span>
              </span>
              <span className="rounded-full border bg-card px-3.5 py-1.5 shadow-xs">
                Маржа:{" "}
                <span className="font-semibold text-money">
                  {formatMoney(totals.margin)} ₽
                </span>
              </span>
            </>
          )}
          {!isAdmin && (
            <span className="inline-flex items-center gap-1 text-xs" data-clients-lock-hint>
              <Lock className="h-3 w-3" />
              {view === "list"
                ? "у клиентов других менеджеров не видны заявки и суммы, открыть их нельзя"
                : "карточку клиента другого менеджера открыть нельзя"}
            </span>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-[0.875rem] border border-dashed border-line-strong bg-card/60 py-16 text-center">
          <Users className="h-8 w-8 text-primary/70" />
          <p className="text-sm font-medium">
            {clients.length === 0 ? "Клиентов пока нет" : "Ничего не найдено"}
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            {clients.length === 0
              ? "Клиенты появляются здесь, когда на доске «Лиды» создаётся лид."
              : "Измените запрос или фильтр."}
          </p>
        </div>
      ) : view === "tiles" ? (
        <ClientTiles clients={visible} onOpen={open} />
      ) : (
        <ClientsTable clients={visible} onOpen={open} />
      )}
    </div>
  );
}
