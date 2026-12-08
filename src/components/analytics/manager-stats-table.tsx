"use client";

import { useMemo, useState } from "react";
import { Pencil } from "lucide-react";
import { PlanBar } from "@/components/plan/plan-progress";
import { PlanEditDialog } from "@/components/plan/plan-edit-dialog";
import { formatPlanPercent, planProgress } from "@/lib/plan-core";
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
 * За месяц (0.19.2) — ещё «План» (у активных менеджеров; ✎ — изменить) и
 * «Выполнение» со шкалой; «Итого» — план команды против всей маржи месяца.
 */
export function ManagerStatsTable({
  rows,
  total,
  period,
  periods,
  plans = null,
  planMonths = [],
}: {
  rows: ManagerStat[];
  total: ManagerTotals;
  /** «YYYY-MM» или null — за всё время. */
  period: string | null;
  periods: string[];
  /** Планы на выбранный месяц (активные менеджеры); null — «за всё время». */
  plans?: Record<string, number> | null;
  /** Месяцы для «С месяца» в окне плана. */
  planMonths?: string[];
}) {
  const [editing, setEditing] = useState<{ id: string; name: string; plan: number } | null>(null);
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
  const showPlan = plans !== null && period !== null;
  const planOf = (id: string): number | null => (plans && id in plans ? plans[id] : null);
  const planTotal = showPlan
    ? Math.round(visible.reduce((acc, r) => acc + Math.round((planOf(r.managerId) ?? 0) * 100), 0)) / 100
    : 0;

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
        <table className={cn("w-full text-[0.8125rem] tabular-nums", showPlan ? "min-w-[60rem]" : "min-w-[44rem]")} data-manager-table>
          <thead className="border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3">
            <tr>
              <th className="px-3.5 py-3 font-semibold">Менеджер</th>
              <th className="px-3.5 py-3 text-right font-semibold">Заявок</th>
              <th className="px-3.5 py-3 text-right font-semibold">Оборот</th>
              <th className="px-3.5 py-3 text-right font-semibold">Маржа</th>
              <th className="px-3.5 py-3 text-right font-semibold">% маржи</th>
              <th className="px-3.5 py-3 text-right font-semibold">Новых лидов</th>
              {showPlan && (
                <>
                  <th className="px-3.5 py-3 text-right font-semibold">План</th>
                  <th className="w-[11rem] px-3.5 py-3 font-semibold">Выполнение</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={showPlan ? 8 : 6} className="px-3.5 py-10 text-center text-sm text-muted-foreground">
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
                  {showPlan && (
                    <PlanCells
                      plan={planOf(r.managerId)}
                      margin={r.margin}
                      onEdit={() => setEditing({ id: r.managerId, name: r.name, plan: planOf(r.managerId) ?? 0 })}
                    />
                  )}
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
              {showPlan && <PlanCells plan={planTotal} margin={totals.margin} total />}
            </tr>
          </tfoot>
        </table>
      </div>
      {editing && period && (
        <PlanEditDialog
          managerId={editing.id}
          managerName={editing.name}
          month={period}
          months={planMonths.length ? planMonths : [period]}
          current={editing.plan}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

/** «План» и «Выполнение» (0.19.2). plan = null — без плана (отключён, «Без менеджера»). */
function PlanCells({ plan, margin, onEdit, total = false }: { plan: number | null; margin: number; onEdit?: () => void; total?: boolean }) {
  if (plan === null) {
    return (
      <>
        <td className="px-3.5 py-3 text-right text-ink-4">—</td>
        <td className="px-3.5 py-3 text-ink-4">—</td>
      </>
    );
  }
  const p = planProgress(margin, plan);
  return (
    <>
      <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono" {...(total ? { "data-mt-plan": "" } : { "data-m-plan": "" })}>
        <span className="inline-flex items-center gap-1">
          {formatMoney(plan)} ₽
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="grid h-6 w-6 place-items-center rounded-md text-ink-3 hover:bg-secondary hover:text-primary"
              title="Изменить план"
              aria-label="Изменить план"
              data-plan-edit
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
        </span>
      </td>
      <td className="px-3.5 py-3">
        <div className="flex items-center gap-2">
          <PlanBar fact={margin} plan={plan} size="sm" className="min-w-[4rem] flex-1" />
          <span
            className={cn(
              "w-[3.25rem] shrink-0 text-right font-mono text-xs font-semibold",
              p.tone === "done" ? "text-money" : p.tone === "mid" ? "text-warn" : "text-destructive",
            )}
            {...(total ? { "data-mt-progress": "" } : { "data-m-progress": "" })}
          >
            {formatPlanPercent(p.percent)}
          </span>
        </div>
      </td>
    </>
  );
}

function Percent({ value }: { value: number | null }) {
  if (value === null) return <span className="text-ink-4">—</span>;
  return <>{value.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %</>;
}
