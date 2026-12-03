"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Users, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import type { ClientRow } from "@/lib/types";

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

export function ClientsTable({
  clients,
  showManager,
}: {
  clients: ClientRow[];
  showManager: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    const words = q.split(/\s+/);
    const qDigits = digits(q);
    return clients.filter((c) => {
      if (qDigits.length >= 3 && digits(c.phone).includes(qDigits)) return true;
      const hay = [c.company, c.contactName, c.phone, c.manager.name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [clients, query]);

  const totals = useMemo(
    () =>
      visible.reduce(
        (acc, c) => ({
          orders: acc.orders + c.ordersCount,
          turnover: acc.turnover + c.turnover,
          margin: acc.margin + c.margin,
        }),
        { orders: 0, turnover: 0, margin: 0 },
      ),
    [visible],
  );

  function open(id: string) {
    router.push(`/clients/${id}`);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
            placeholder="Поиск: компания, контакт, телефон…"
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
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          <span>
            Клиентов: <span className="font-medium text-foreground">{visible.length}</span>
            {query ? ` из ${clients.length}` : ""}
          </span>
          <span>
            Заявок: <span className="font-medium text-foreground">{totals.orders}</span>
          </span>
          <span>
            Оборот: <span className="font-medium text-foreground">{formatMoney(totals.turnover)} ₽</span>
          </span>
          <span>
            Маржа:{" "}
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              {formatMoney(totals.margin)} ₽
            </span>
          </span>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-16 text-center">
          <Users className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm font-medium">
            {clients.length === 0 ? "Клиентов пока нет" : "Ничего не найдено"}
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            {clients.length === 0
              ? "Лид становится клиентом, когда по нему создана первая заявка."
              : "Измените запрос поиска."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Клиент</th>
                <th className="px-3 py-2 font-medium">Телефон</th>
                <th className="px-3 py-2 text-center font-medium">Заявок</th>
                <th className="px-3 py-2 text-center font-medium">В работе</th>
                <th className="px-3 py-2 text-right font-medium">Оборот</th>
                <th className="px-3 py-2 text-right font-medium">Маржа</th>
                <th className="px-3 py-2 font-medium">Последняя заявка</th>
                {showManager && <th className="px-3 py-2 font-medium">Менеджер</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => open(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") open(c.id);
                  }}
                  tabIndex={0}
                  className="cursor-pointer border-b transition-colors last:border-0 hover:bg-accent/50 focus:bg-accent/50 focus:outline-none"
                >
                  <td className="max-w-[240px] px-3 py-2.5">
                    <div className="truncate font-medium">{c.company}</div>
                    {c.contactName && (
                      <div className="truncate text-xs text-muted-foreground">{c.contactName}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">{c.phone}</td>
                  <td className="px-3 py-2.5 text-center font-medium">{c.ordersCount}</td>
                  <td className="px-3 py-2.5 text-center">
                    <span
                      className={cn(
                        c.activeOrdersCount > 0
                          ? "rounded-full bg-blue-500/15 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-300"
                          : "text-muted-foreground",
                      )}
                    >
                      {c.activeOrdersCount}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">{formatMoney(c.turnover)} ₽</td>
                  <td
                    className={cn(
                      "whitespace-nowrap px-3 py-2.5 text-right font-medium",
                      c.margin < 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    {formatMoney(c.margin)} ₽
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                    {c.lastOrderAt ? formatDate(c.lastOrderAt) : "—"}
                  </td>
                  {showManager && (
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{c.manager.name}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
