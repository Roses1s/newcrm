// План менеджера по марже (0.19.2) — чистые функции (без базы): их берут
// и сервер, и клиент (боковое меню, «Аналитика»), и юнит-тесты.

/** Стандартный план на месяц, ₽ (решение заказчика). */
export const DEFAULT_PLAN = 300000;
/** Верхняя граница суммы плана (DECIMAL(12,2)). */
export const MAX_PLAN = 9_999_999_999;

export type PlanEntry = { fromMonth: string; amount: number };

/**
 * План на месяц: последняя запись с fromMonth ≤ month (сумма действует с
 * этого месяца и дальше, пока Admin её не поменяет); без записей — 300 000.
 */
export function planForMonth(entries: readonly PlanEntry[], month: string): number {
  let best: PlanEntry | null = null;
  for (const e of entries) {
    if (e.fromMonth <= month && (!best || e.fromMonth > best.fromMonth)) best = e;
  }
  return best ? best.amount : DEFAULT_PLAN;
}

/** Цвет шкалы: до 50 % — красный, 50–99 % — жёлтый, от 100 % — зелёный. */
export type PlanTone = "low" | "mid" | "done";

export interface PlanProgress {
  /** Выполнение, % (может быть больше 100 и меньше 0 — при отрицательной марже). */
  percent: number;
  /** Ширина заполнения шкалы, 0–100. */
  fill: number;
  tone: PlanTone;
  /** Сколько осталось до плана, ₽ (0 — план выполнен). */
  left: number;
}

export function planProgress(fact: number, plan: number): PlanProgress {
  const percent = plan > 0 ? (fact / plan) * 100 : fact > 0 ? 100 : 0;
  const fill = Math.max(0, Math.min(100, percent));
  const tone: PlanTone = percent >= 100 ? "done" : percent >= 50 ? "mid" : "low";
  const left = Math.max(0, Math.round((plan - fact) * 100) / 100);
  return { percent, fill, tone, left };
}

/** «87 %», «112 %», «0 %» — без дробей; 99,6 % не округляется до «100 %». */
export function formatPlanPercent(percent: number): string {
  const v = percent >= 100 ? Math.floor(percent) : Math.min(99, Math.round(percent));
  return `${v.toLocaleString("ru-RU")} %`;
}

/** Сумма плана из ввода: «300 000», «250000,50» → число; иначе null. */
export function parsePlanAmount(raw: unknown): number | null {
  const text = typeof raw === "number" ? null : String(raw ?? "").replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (text === "") return null; // пусто — не «0»
  const n = typeof raw === "number" ? raw : Number(text);
  if (!Number.isFinite(n) || n < 0 || n > MAX_PLAN) return null;
  return Math.round(n * 100) / 100;
}
