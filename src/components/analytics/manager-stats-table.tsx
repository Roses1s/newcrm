"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useBoardSearch } from "@/components/board-search";
import { NativeSelect } from "@/components/ui/native-select";
import { Label } from "@/components/ui/label";
import { NO_MANAGER_ROW, marginPercent, monthLabel, sumManagerStats, type ManagerStat, type ManagerTotals } from "@/lib/monthly-stats";
import { cn, formatMoney } from "@/lib/utils";

/**
 * «По менеджерам» (0.17.1, только Admin): за месяц (по умолчанию текущий)
 * или за всё время. «Итого» без поиска — по всем заявкам периода (= итог
 * месяца в таблице выше и в реестре); с поиском в шапке — по показанным
 * строкам. Клик по менеджеру — его «Заявки» за этот месяц.
 */
export function ManagerStatsTable({
  rows,
  total,
  period,
  periods,
}: {
  rows: ManagerStat[];
  total: ManagerTotals;
  /** «YYYY-MM» или null — за всё время. */
  period: string | null;
  periods: string[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { query } = useBoardSearch();

  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().replace(/ё/g, "е").split(/\s+/).filter(Boolean);
    if (!words.length) return rows;
    return rows.filter((r) => words.every((w) => r.name.toLowerCase().replace(/ё/g, "е").includes(w)));
  }, [rows, query]);
  const filtered = visible.length !== rows.length;
  // Месяц из адреса без данных — тоже в списке, чтобы переключатель его показывал.
  const options = period && !periods.includes(period) ? [...periods, period].sort().reverse() : periods;
  const totals = filtered ? sumManagerStats(visible) : total;

  function choose(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("period", value);
    router.push(`/analytics?${params.toString()}`);
  }

  const ordersHref = (managerId: string) =>
    `/orders?manager=${encodeURIComponent(managerId)}${period ? `&month=${period}` : ""}`;

  return (
    <section className="flex flex-col gap-3" data-manager-stats>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[1.0625rem] font-bold tracking-[-0.015em]">По менеджерам</h2>
          <p className="text-xs text-muted-foreground">
            Заявки и лиды — за менеджером, за которым клиент закреплён сейчас. Маржа каждого менеджера
            округляется отдельно, поэтому сумма колонки может отличаться от «Итого» на копейки.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="period-filter" className="text-sm">
            Период:
          </Label>
          <NativeSelect id="period-filter" value={period ?? "all"} onChange={(e) => choose(e.target.value)} className="w-auto">
            {options.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
            <option value="all">За всё время</option>
          </NativeSelect>
        </div>
      </div>

      <div className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
        <table className="w-full min-w-[44rem] text-[0.8125rem] tabular-nums" data-manager-table>
          <thead className="border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3">
            <tr>
              <th className="px-3.5 py-3 font-semibold">Менеджер</th>
              <th className="px-3.5 py-3 text-right font-semibold">Заявок</th>
              <th className="px-3.5 py-3 text-right font-semibold">Оборот</th>
              <th className="px-3.5 py-3 text-right font-semibold">Маржа</th>
              <th className="px-3.5 py-3 text-right font-semibold">% маржи</th>
              <th className="px-3.5 py-3 text-right font-semibold">Новых лидов</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3.5 py-10 text-center text-sm text-muted-foreground">
                  {rows.length === 0 ? "Менеджеров пока нет." : "Ничего не найдено — измените поиск в шапке."}
                </td>
              </tr>
            ) : (
              visible.map((r) => (
                <tr key={r.managerId} className="border-b last:border-b-0 hover:bg-surface-2/50" data-manager-row={r.managerId}>
                  <td className="px-3.5 py-3 font-semibold">
                    {r.managerId === NO_MANAGER_ROW ? (
                      // Клиенты в отказе (0.19.1) — до «Взять себе».
                      <span className="text-muted-foreground" title="Клиенты в отказе — пока их никто не взял">
                        {r.name}
                      </span>
                    ) : (
                      <Link
                        href={ordersHref(r.managerId)}
                        className="hover:text-primary hover:underline"
                        title={period ? `Заявки менеджера за ${monthLabel(period).toLowerCase()}` : "Все заявки менеджера"}
                      >
                        {r.name}
                      </Link>
                    )}
                  </td>
                  <td className="px-3.5 py-3 text-right" data-m-count>
                    {r.count}
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono" data-m-turnover>
                    {formatMoney(r.turnover)} ₽
                  </td>
                  <td
                    className={cn("whitespace-nowrap px-3.5 py-3 text-right font-mono font-semibold", r.margin < 0 ? "text-destructive" : "text-money")}
                    data-m-margin
                  >
                    {formatMoney(r.margin)} ₽
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono text-muted-foreground">
                    <Percent value={marginPercent(r.margin, r.turnover)} />
                  </td>
                  <td className="px-3.5 py-3 text-right" data-m-leads>
                    {r.newLeads}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot data-manager-totals>
            <tr className="border-t bg-surface-2/60 font-semibold">
              <td className="px-3.5 py-3 text-xs text-muted-foreground">{filtered ? "Итого по найденным" : "Итого"}</td>
              <td className="px-3.5 py-3 text-right" data-mt-count>
                {totals.count}
              </td>
              <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono" data-mt-turnover>
                {formatMoney(totals.turnover)} ₽
              </td>
              <td className={cn("whitespace-nowrap px-3.5 py-3 text-right font-mono", totals.margin < 0 && "text-destructive")} data-mt-margin>
                {formatMoney(totals.margin)} ₽
              </td>
              <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono text-muted-foreground">
                <Percent value={marginPercent(totals.margin, totals.turnover)} />
              </td>
              <td className="px-3.5 py-3 text-right" data-mt-leads>
                {totals.newLeads}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function Percent({ value }: { value: number | null }) {
  if (value === null) return <span className="text-ink-4">—</span>;
  return <>{value.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %</>;
}
