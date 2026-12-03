"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Search, Users, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { stageDot } from "@/lib/constants";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import type { ClientRow } from "@/lib/types";

type Scope = "all" | "mine" | "withOrders";

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

const LOCK_TITLE = "Клиент другого менеджера — карточка недоступна";

export function ClientsTable({
  clients,
  isAdmin,
}: {
  clients: ClientRow[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("all");

  const mineCount = useMemo(() => clients.filter((c) => c.canOpen).length, [clients]);
  const withOrdersCount = useMemo(
    () => clients.filter((c) => (c.ordersCount ?? 0) > 0).length,
    [clients],
  );

  const visible = useMemo(() => {
    let list = clients;
    if (scope === "mine") list = list.filter((c) => c.canOpen);
    if (scope === "withOrders") list = list.filter((c) => (c.ordersCount ?? 0) > 0);

    const q = query.trim().toLowerCase();
    if (!q) return list;
    const words = q.split(/\s+/);
    const qDigits = digits(q);
    return list.filter((c) => {
      if (qDigits.length >= 3 && c.phone && digits(c.phone).includes(qDigits)) return true;
      const hay = [c.company, c.contactName, c.phone, c.manager.name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [clients, query, scope]);

  // Итоги — только по своим клиентам (по чужим данных нет).
  const totals = useMemo(
    () =>
      visible.reduce(
        (acc, c) => ({
          orders: acc.orders + (c.ordersCount ?? 0),
          turnover: acc.turnover + (c.turnover ?? 0),
          margin: acc.margin + (c.margin ?? 0),
        }),
        { orders: 0, turnover: 0, margin: 0 },
      ),
    [visible],
  );

  function open(c: ClientRow) {
    if (c.canOpen) router.push(`/leads/${c.id}?from=clients`);
  }

  const scopes: { value: Scope; label: string; count: number }[] = [
    { value: "all", label: "Все клиенты", count: clients.length },
    ...(isAdmin ? [] : [{ value: "mine" as Scope, label: "Мои", count: mineCount }]),
    { value: "withOrders", label: "С заявками", count: withOrdersCount },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
            placeholder="Поиск: компания, контакт, телефон, менеджер…"
            aria-label="Поиск клиентов"
            className="pl-8 pr-8"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Очистить поиск"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {scopes.map((s) => {
            const active = scope === s.value;
            return (
              <button
                key={s.value}
                type="button"
                onClick={() => setScope(s.value)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                )}
              >
                {s.label}
                <span className={cn("ml-1.5", active ? "opacity-80" : "opacity-60")}>{s.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span className="rounded-md border bg-card px-3 py-1 shadow-sm">
          Показано: <span className="font-medium text-foreground">{visible.length}</span> из{" "}
          {clients.length}
        </span>
        <span className="rounded-md border bg-card px-3 py-1 shadow-sm">
          Заявок: <span className="font-medium text-foreground">{totals.orders}</span>
        </span>
        <span className="rounded-md border bg-card px-3 py-1 shadow-sm">
          Оборот: <span className="font-semibold text-foreground">{formatMoney(totals.turnover)} ₽</span>
        </span>
        <span className="rounded-md border bg-card px-3 py-1 shadow-sm">
          Маржа:{" "}
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {formatMoney(totals.margin)} ₽
          </span>
        </span>
        {!isAdmin && (
          <span className="inline-flex items-center gap-1 text-xs">
            <Lock className="h-3 w-3" />
            клиенты других менеджеров видны без контактов и сумм, открыть их нельзя
          </span>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-16 text-center">
          <Users className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm font-medium">
            {clients.length === 0 ? "Клиентов пока нет" : "Ничего не найдено"}
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            {clients.length === 0
              ? "Клиенты появляются здесь, когда на доске «Лиды» создаётся лид."
              : "Измените запрос или фильтр."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Клиент</th>
                <th className="px-3 py-2 font-medium">Телефон</th>
                <th className="px-3 py-2 font-medium">Этап</th>
                <th className="px-3 py-2 text-center font-medium">Заявок</th>
                <th className="px-3 py-2 text-center font-medium">В работе</th>
                <th className="px-3 py-2 text-right font-medium">Оборот</th>
                <th className="px-3 py-2 text-right font-medium">Маржа</th>
                <th className="px-3 py-2 font-medium">Последняя заявка</th>
                <th className="px-3 py-2 font-medium">Менеджер</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => {
                const stage = { dot: stageDot(c.stage.color), label: c.stage.name };
                const locked = !c.canOpen;
                return (
                  <tr
                    key={c.id}
                    onClick={locked ? undefined : () => open(c)}
                    onKeyDown={
                      locked
                        ? undefined
                        : (e) => {
                            if (e.key === "Enter") open(c);
                          }
                    }
                    tabIndex={locked ? undefined : 0}
                    title={locked ? LOCK_TITLE : undefined}
                    aria-disabled={locked || undefined}
                    className={cn(
                      "border-b transition-colors last:border-0",
                      locked
                        ? "cursor-not-allowed bg-muted/20 text-muted-foreground"
                        : "cursor-pointer hover:bg-accent/50 focus:bg-accent/50 focus:outline-none",
                    )}
                  >
                    <td className="max-w-[260px] px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        {locked && <Lock className="h-3.5 w-3.5 shrink-0" aria-label={LOCK_TITLE} />}
                        <span className={cn("truncate", !locked && "font-medium")}>{c.company}</span>
                      </div>
                      {c.contactName && (
                        <div className="truncate text-xs text-muted-foreground">{c.contactName}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {locked ? <Hidden /> : c.phone}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-xs">
                        <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
                        {stage.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center font-medium">
                      {locked ? <Hidden /> : c.ordersCount}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {locked ? (
                        <Hidden />
                      ) : (
                        <span
                          className={cn(
                            (c.activeOrdersCount ?? 0) > 0
                              ? "rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {c.activeOrdersCount}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      {locked ? <Hidden /> : `${formatMoney(c.turnover ?? 0)} ₽`}
                    </td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-3 py-2.5 text-right font-medium",
                        !locked &&
                          ((c.margin ?? 0) < 0
                            ? "text-destructive"
                            : "text-emerald-600 dark:text-emerald-400"),
                      )}
                    >
                      {locked ? <Hidden /> : `${formatMoney(c.margin ?? 0)} ₽`}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {locked ? <Hidden /> : c.lastOrderAt ? formatDate(c.lastOrderAt) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                      {c.manager.name}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Hidden() {
  return <span className="text-muted-foreground/60">—</span>;
}
