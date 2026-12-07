"use client";

import { useMemo } from "react";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { useBoardSearch } from "@/components/board-search";
import { marginPercent, sumMonthlyStats, type MonthStat } from "@/lib/monthly-stats";
import { cn, formatMoney } from "@/lib/utils";

/**
 * Таблица «Итоги по месяцам» (0.16.0) — как листы месяцев в реестре.
 * Поиск в шапке фильтрует месяцы («ноябрь», «2026»); итог — по показанным.
 */
export function MonthlyTable({ rows, managerId }: { rows: MonthStat[]; managerId: string | null }) {
  const { query } = useBoardSearch();
  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().replace(/ё/g, "е").split(/\s+/).filter(Boolean);
    if (!words.length) return rows;
    return rows.filter((r) => {
      const hay = `${r.label} ${r.month}`.toLowerCase().replace(/ё/g, "е");
      return words.every((w) => hay.includes(w));
    });
  }, [rows, query]);
  const totals = useMemo(() => sumMonthlyStats(visible), [visible]);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-[0.875rem] border border-dashed border-line-strong bg-card/60 py-16 text-center">
        <BarChart3 className="h-8 w-8 text-primary/70" />
        <p className="text-sm font-medium">Заявок пока нет</p>
        <p className="max-w-sm text-xs text-muted-foreground">Итоги по месяцам появятся после первой заявки.</p>
      </div>
    );
  }

  const ordersHref = (month: string) =>
    `/orders?month=${month}${managerId ? `&manager=${encodeURIComponent(managerId)}` : ""}`;

  return (
    <div className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
      <table className="w-full min-w-[40rem] text-[0.8125rem] tabular-nums" data-monthly-table>
        <thead className="border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3">
          <tr>
            <th className="px-3.5 py-3 font-semibold">Месяц</th>
            <th className="px-3.5 py-3 text-right font-semibold">Заявок</th>
            <th className="px-3.5 py-3 text-right font-semibold">Оборот</th>
            <th className="px-3.5 py-3 text-right font-semibold">Маржа</th>
            <th className="px-3.5 py-3 text-right font-semibold">% маржи</th>
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-3.5 py-10 text-center text-sm text-muted-foreground">
                Ничего не найдено — измените поиск в шапке.
              </td>
            </tr>
          ) : (
            visible.map((r) => (
              <tr key={r.month} className="border-b last:border-b-0 hover:bg-surface-2/50" data-month-row={r.month}>
                <td className="px-3.5 py-3 font-semibold">
                  <Link href={ordersHref(r.month)} className="hover:text-primary hover:underline" title={`Заявки за ${r.label.toLowerCase()}`}>
                    {r.label}
                  </Link>
                </td>
                <td className="px-3.5 py-3 text-right" data-month-count>
                  {r.count}
                </td>
                <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono" data-month-turnover>
                  {formatMoney(r.turnover)} ₽
                </td>
                <td
                  className={cn("whitespace-nowrap px-3.5 py-3 text-right font-mono font-semibold", r.margin < 0 ? "text-destructive" : "text-money")}
                  data-month-margin
                >
                  {formatMoney(r.margin)} ₽
                </td>
                <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono text-muted-foreground" data-month-percent>
                  <Percent value={marginPercent(r.margin, r.turnover)} />
                </td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot data-monthly-totals>
          <tr className="border-t bg-surface-2/60 font-semibold">
            <td className="px-3.5 py-3 text-xs text-muted-foreground">Итого</td>
            <td className="px-3.5 py-3 text-right" data-total-count>
              {totals.count}
            </td>
            <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono" data-total-turnover>
              {formatMoney(totals.turnover)} ₽
            </td>
            <td
              className={cn("whitespace-nowrap px-3.5 py-3 text-right font-mono", totals.margin < 0 && "text-destructive")}
              data-total-margin
            >
              {formatMoney(totals.margin)} ₽
            </td>
            <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono text-muted-foreground" data-total-percent>
              <Percent value={marginPercent(totals.margin, totals.turnover)} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Percent({ value }: { value: number | null }) {
  if (value === null) return <span className="text-ink-4">—</span>;
  return <>{value.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %</>;
}
