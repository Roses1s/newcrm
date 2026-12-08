"use client";

import { Target } from "lucide-react";
import { cn, formatMoney } from "@/lib/utils";
import { monthLabel } from "@/lib/monthly-stats";
import { formatPlanPercent, planProgress, type PlanTone } from "@/lib/plan-core";
import type { SidebarPlan } from "@/lib/types";

const TONE_TEXT: Record<PlanTone, string> = { low: "text-destructive", mid: "text-warn", done: "text-money" };
const TONE_STROKE: Record<PlanTone, string> = { low: "stroke-destructive", mid: "stroke-warn", done: "stroke-money" };

/**
 * Шкала выполнения плана (0.19.2): градиент красный → жёлтый → зелёный по всей
 * длине, заполнение показывает его часть — чем ближе к плану, тем «зеленее»
 * край. Отметка — половина плана.
 */
export function PlanBar({ fact, plan, size = "md", className }: { fact: number; plan: number; size?: "sm" | "md"; className?: string }) {
  const p = planProgress(fact, plan);
  return (
    <div
      className={cn("relative w-full overflow-hidden rounded-full bg-secondary", size === "sm" ? "h-1.5" : "h-2", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p.fill)}
      aria-label={`Выполнение плана ${formatPlanPercent(p.percent)}`}
      data-plan-bar={p.tone}
    >
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{
          width: `${p.fill}%`,
          backgroundImage: "linear-gradient(90deg, hsl(var(--destructive)), hsl(var(--warn)) 50%, hsl(var(--money)))",
          // Градиент — на всю длину шкалы, а не на заполненную часть.
          backgroundSize: p.fill > 0 ? `${(100 / p.fill) * 100}% 100%` : undefined,
        }}
      />
      <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-card/80" />
    </div>
  );
}

/** Подпись «План на декабрь» / «План команды · декабрь». */
function title(data: SidebarPlan): string {
  const month = monthLabel(data.month).split(" ")[0].toLowerCase();
  // Винительный падеж названий месяцев совпадает с именительным: «План на май».
  return data.scope === "team" ? `План команды · ${month}` : `План на ${month}`;
}

function tooltip(data: SidebarPlan): string {
  const p = planProgress(data.fact, data.plan);
  const lines = [
    `${title(data)}: ${formatPlanPercent(p.percent)}`,
    `Маржа ${formatMoney(data.fact)} ₽ из ${formatMoney(data.plan)} ₽`,
    p.left > 0 ? `Осталось ${formatMoney(p.left)} ₽` : "План выполнен",
  ];
  if (data.scope === "team") lines.push(`Менеджеров в плане: ${data.managers}`);
  return lines.join("\n");
}

/**
 * Блок «План» в боковом меню (0.19.2): менеджеру — свой план по марже за
 * текущий месяц, Admin — план команды. В узком меню — кольцо с процентом.
 */
export function PlanWidget({ data, collapsed = false }: { data: SidebarPlan; collapsed?: boolean }) {
  const p = planProgress(data.fact, data.plan);
  const pct = formatPlanPercent(p.percent);

  if (collapsed) {
    const r = 15;
    const c = 2 * Math.PI * r;
    return (
      <div className="group relative mx-auto mb-1 grid h-11 w-11 place-items-center" title={tooltip(data)} data-plan-widget="collapsed" data-plan-tone={p.tone}>
        <svg viewBox="0 0 36 36" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx="18" cy="18" r={r} fill="none" strokeWidth="3.5" className="stroke-secondary" />
          <circle
            cx="18"
            cy="18"
            r={r}
            fill="none"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - p.fill / 100)}
            className={cn("transition-[stroke-dashoffset] duration-500", TONE_STROKE[p.tone])}
          />
        </svg>
        <span className={cn("relative font-mono text-[0.625rem] font-bold tabular-nums", TONE_TEXT[p.tone])}>
          {p.percent >= 1000 ? "999+" : formatPlanPercent(Math.max(0, p.percent)).replace(/\s%$/, "")}
        </span>
      </div>
    );
  }

  return (
    <div className="mb-2 rounded-[0.75rem] border bg-surface-2/60 px-3 py-2.5" data-plan-widget={data.scope} data-plan-tone={p.tone} title={tooltip(data)}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-ink-3">
          <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span className="truncate">{title(data)}</span>
        </span>
        <span className={cn("font-mono text-[0.8125rem] font-bold tabular-nums", TONE_TEXT[p.tone])} data-plan-percent>
          {pct}
        </span>
      </div>
      <PlanBar fact={data.fact} plan={data.plan} className="mt-2" />
      <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono text-[0.6875rem] tabular-nums">
        <span className="truncate font-semibold text-foreground" data-plan-fact>
          {formatMoney(Math.round(data.fact))}
        </span>
        <span className="shrink-0 text-ink-3" data-plan-amount>
          из {formatMoney(Math.round(data.plan))} ₽
        </span>
      </div>
      <div className="mt-0.5 text-[0.6875rem] text-ink-3" data-plan-left>
        {p.left > 0 ? `Осталось ${formatMoney(Math.round(p.left))} ₽` : "План выполнен"}
      </div>
    </div>
  );
}
