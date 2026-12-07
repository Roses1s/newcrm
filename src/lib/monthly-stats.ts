// Итоги по месяцам (0.16.0) — как листы месяцев в рабочем реестре.
// Месяц — по «Дате заявки» (МСК). Маржа месяца — точная сумма маржей его
// заявок, округлённая до копеек (= `=SUM(P2:P28)` листа); общий итог — сумма
// округлённых итогов месяцев. % маржи = маржа месяца / оборот месяца.
// Модуль без обращения к БД — используется и на сервере, и в браузере.

import { exactMarginsByMonth, monthKeyOf, monthlyMarginTotal, type OrderForTotals } from "@/lib/order-money";

const MONTHS = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

/** «2026-12» → «Декабрь 2026»; некорректный ключ — как есть. */
export function monthLabel(key: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  const name = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && name ? `${name} ${m[1]}` : key;
}

/** Ключ месяца из адреса «?month=2026-12»; иначе null. */
export function parseMonthKey(value: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? value! : null;
}

export interface MonthStat {
  /** «YYYY-MM» */
  month: string;
  /** «Декабрь 2026» */
  label: string;
  /** Все заявки месяца (и без ставок). */
  count: number;
  /** Оборот — сумма цен заказчика (с налогом), ₽. */
  turnover: number;
  /** Маржа месяца, ₽ (точная сумма, одно округление). */
  margin: number;
}

export interface MonthTotals {
  count: number;
  turnover: number;
  /** Сумма округлённых итогов месяцев. */
  margin: number;
}

/** Строки по месяцам — новые сверху. */
export function buildMonthlyStats(orders: OrderForTotals[]): MonthStat[] {
  const byMonth = new Map<string, OrderForTotals[]>();
  for (const o of orders) {
    const key = monthKeyOf(o.createdAt);
    const list = byMonth.get(key);
    if (list) list.push(o);
    else byMonth.set(key, [o]);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([month, list]) => ({
      month,
      label: monthLabel(month),
      count: list.length,
      turnover: list.reduce((kop, o) => kop + Math.round((o.clientRate ?? 0) * 100), 0) / 100,
      margin: monthlyMarginTotal(exactMarginsByMonth(list)),
    }));
}

/** Итог по строкам месяцев (маржа — сумма округлённых месяцев, в копейках). */
export function sumMonthlyStats(rows: MonthStat[]): MonthTotals {
  let count = 0;
  let turnover = 0;
  let margin = 0;
  for (const r of rows) {
    count += r.count;
    turnover += Math.round(r.turnover * 100);
    margin += Math.round(r.margin * 100);
  }
  return { count, turnover: turnover / 100, margin: margin / 100 };
}

/** % маржи = маржа / оборот; без оборота — null. Одна цифра после запятой. */
export function marginPercent(margin: number, turnover: number): number | null {
  if (!turnover) return null;
  return Math.round((margin / turnover) * 1000) / 10;
}
