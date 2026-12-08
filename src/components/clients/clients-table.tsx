"use client";

import { LostBadge } from "@/components/refusal/lost-ribbon";
import { Lock } from "lucide-react";
import { stageDot } from "@/lib/constants";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import type { ClientRow } from "@/lib/types";
import { CompanyLogo } from "@/components/leads/company-logo";

export const LOCK_TITLE = "Клиент другого менеджера — карточка недоступна";

/**
 * «Клиенты» — вид «Список» (таблица). Фильтры, поиск и итоги — в
 * `ClientsView`; сюда приходит уже отфильтрованный список.
 */
export function ClientsTable({ clients, onOpen }: { clients: ClientRow[]; onOpen: (c: ClientRow) => void }) {
  const open = onOpen;
  return (
    <div data-clients-list className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
      <table className="w-full min-w-[56.25rem] text-[0.8125rem] tabular-nums">
        <thead className="border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3">
          <tr>
            <th className="px-3.5 py-3 font-semibold">Клиент</th>
            <th className="px-3.5 py-3 font-semibold">Телефон</th>
            <th className="px-3.5 py-3 font-semibold">Этап</th>
            <th className="px-3.5 py-3 text-center font-semibold">Заявок</th>
            <th className="px-3.5 py-3 text-center font-semibold">В работе</th>
            <th className="px-3.5 py-3 text-right font-semibold">Оборот</th>
            <th className="px-3.5 py-3 text-right font-semibold">Маржа</th>
            <th className="px-3.5 py-3 font-semibold">Последняя заявка</th>
            <th className="px-3.5 py-3 font-semibold">Менеджер</th>
          </tr>
        </thead>
        <tbody>
          {clients.map((c) => {
            const stage = c.stage ? { dot: stageDot(c.stage.color), label: c.stage.name } : null;
            const locked = !c.canOpen;
            // Заявок и сумм нет у чужого клиента и (у менеджера) у клиента в отказе.
            const noData = c.ordersCount === null;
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
                    : "cursor-pointer hover:bg-surface-hover focus:bg-surface-hover focus:outline-none",
                )}
              >
                <td className="max-w-[16.25rem] px-3.5 py-3">
                  <div className="flex items-center gap-1.5">
                    {locked && <Lock className="h-3.5 w-3.5 shrink-0" aria-label={LOCK_TITLE} />}
                    <CompanyLogo url={c.logoUrl} className="h-6 w-6" />
                    <span className={cn("truncate", !locked && "font-medium")}>{c.company}</span>
                    {c.refusal && <LostBadge className="ml-1" />}
                  </div>
                  {c.contactName && (
                    <div className="truncate text-xs text-muted-foreground">{c.contactName}</div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3.5 py-3">
                  {c.phone}
                </td>
                <td className="whitespace-nowrap px-3.5 py-3">
                  {stage ? (
                    <span className="inline-flex items-center gap-1.5 text-xs">
                      <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
                      {stage.label}
                    </span>
                  ) : (
                    <span className="text-xs text-destructive" title={c.refusal ? `Отказ: ${c.refusal.reason}` : undefined}>
                      Отказ{c.refusal ? `: ${c.refusal.reason}` : ""}
                    </span>
                  )}
                </td>
                <td className="px-3.5 py-3 text-center font-medium">
                  {noData ? <Hidden /> : c.ordersCount}
                </td>
                <td className="px-3.5 py-3 text-center">
                  {noData ? (
                    <Hidden />
                  ) : (
                    <span
                      className={cn(
                        (c.activeOrdersCount ?? 0) > 0
                          ? "rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-ink"
                          : "text-muted-foreground",
                      )}
                    >
                      {c.activeOrdersCount}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3.5 py-3 text-right">
                  {noData ? <Hidden /> : `${formatMoney(c.turnover ?? 0)} ₽`}
                </td>
                <td
                  className={cn(
                    "whitespace-nowrap px-3.5 py-3 text-right font-medium",
                    !noData &&
                      ((c.margin ?? 0) < 0
                        ? "text-destructive"
                        : "text-money"),
                  )}
                >
                  {noData ? <Hidden /> : `${formatMoney(c.margin ?? 0)} ₽`}
                </td>
                <td className="whitespace-nowrap px-3.5 py-3 text-muted-foreground">
                  {c.lastOrderAt ? formatDate(c.lastOrderAt) : "—"}
                </td>
                <td className="whitespace-nowrap px-3.5 py-3 text-muted-foreground">
                  {c.manager?.name ?? "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Прочерк вместо скрытых данных чужого клиента. */
export function Hidden() {
  return <span className="text-muted-foreground/60">—</span>;
}
