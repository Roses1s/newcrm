// Итоги по месяцам (0.16.0) — как листы месяцев в рабочем реестре.
// Месяц — по «Дате заявки» (время CRM). Маржа месяца — точная сумма маржей его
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

// ---------------------------------------------------------------------------
// «По менеджерам» (0.17.1, только Admin): заявки, оборот, маржа и новые лиды
// каждого менеджера за месяц или за всё время. Заявка и лид считаются за
// менеджером, за которым клиент закреплён СЕЙЧАС (как «Заявки», «Клиенты» и
// фильтр «Аналитики»). Маржа менеджера — по правилу «по месяцам» (каждый
// месяц округляется отдельно), поэтому сумма колонки может отличаться от
// «Итого» на копейки: «Итого» считается по всем заявкам сразу и совпадает с
// итогом месяца в таблице выше (и с реестром).
// ---------------------------------------------------------------------------

/** managerId строки «Без менеджера» — клиенты в отказе (0.19.1). */
export const NO_MANAGER_ROW = "none";

export interface ManagerStat {
  /** id менеджера или NO_MANAGER_ROW. */
  managerId: string;
  /** ФИО; у отключённых — «ФИО (отключён)». */
  name: string;
  count: number;
  turnover: number;
  margin: number;
  /** Лиды, созданные в периоде (по дате создания, время CRM). */
  newLeads: number;
}

export interface ManagerTotals {
  count: number;
  turnover: number;
  margin: number;
  newLeads: number;
}

/**
 * Строки «По менеджерам». period — «YYYY-MM» или null (за всё время).
 * Показываются активные сотрудники из `people` и все, у кого в периоде есть
 * заявки или новые лиды (в т. ч. отключённые). Сортировка — по марже, затем
 * по обороту и имени. managerId = null — клиент в отказе (0.19.1): строка
 * «Без менеджера» в самом низу, если у таких клиентов есть заявки или новые
 * лиды в периоде.
 */
export function buildManagerStats(
  orders: (OrderForTotals & { managerId: string | null })[],
  leads: { managerId: string | null; createdAt: Date | string }[],
  people: { id: string; name: string; isActive: boolean }[],
  period: string | null,
): { rows: ManagerStat[]; total: ManagerTotals } {
  const inPeriod = (at: Date | string) => !period || monthKeyOf(at) === period;
  const ords = orders.filter((o) => inPeriod(o.createdAt));
  const keyOf = (id: string | null) => id ?? NO_MANAGER_ROW;
  const newLeads = new Map<string, number>();
  for (const l of leads) if (inPeriod(l.createdAt)) newLeads.set(keyOf(l.managerId), (newLeads.get(keyOf(l.managerId)) ?? 0) + 1);
  const byManager = new Map<string, OrderForTotals[]>();
  for (const o of ords) byManager.set(keyOf(o.managerId), [...(byManager.get(keyOf(o.managerId)) ?? []), o]);

  const kopOf = (list: OrderForTotals[]) => list.reduce((kop, o) => kop + Math.round((o.clientRate ?? 0) * 100), 0);
  const rows: ManagerStat[] = people
    .map((p) => {
      const list = byManager.get(p.id) ?? [];
      return {
        managerId: p.id,
        name: p.isActive ? p.name : `${p.name} (отключён)`,
        count: list.length,
        turnover: kopOf(list) / 100,
        margin: monthlyMarginTotal(exactMarginsByMonth(list)),
        newLeads: newLeads.get(p.id) ?? 0,
        active: p.isActive,
      };
    })
    .filter((r) => r.active || r.count > 0 || r.newLeads > 0)
    .map(({ active: _active, ...r }) => r)
    .sort((a, b) => b.margin - a.margin || b.turnover - a.turnover || a.name.localeCompare(b.name, "ru"));
  const none = byManager.get(NO_MANAGER_ROW) ?? [];
  const noneLeads = newLeads.get(NO_MANAGER_ROW) ?? 0;
  if (none.length > 0 || noneLeads > 0) {
    rows.push({
      managerId: NO_MANAGER_ROW,
      name: "Без менеджера",
      count: none.length,
      turnover: kopOf(none) / 100,
      margin: monthlyMarginTotal(exactMarginsByMonth(none)),
      newLeads: noneLeads,
    });
  }

  return {
    rows,
    total: {
      count: ords.length,
      turnover: kopOf(ords) / 100,
      margin: monthlyMarginTotal(exactMarginsByMonth(ords)),
      newLeads: [...newLeads.values()].reduce((a, b) => a + b, 0),
    },
  };
}

/** Итог по показанным строкам (поиск в шапке): маржа — сумма округлённых. */
export function sumManagerStats(rows: ManagerStat[]): ManagerTotals {
  let count = 0;
  let turnover = 0;
  let margin = 0;
  let newLeads = 0;
  for (const r of rows) {
    count += r.count;
    turnover += Math.round(r.turnover * 100);
    margin += Math.round(r.margin * 100);
    newLeads += r.newLeads;
  }
  return { count, turnover: turnover / 100, margin: margin / 100, newLeads };
}

/** Месяцы для переключателя: где есть заявки или лиды, и текущий — новые сверху. */
export function periodOptions(dates: (Date | string)[], current: string): string[] {
  return sortPeriods(dates.map((d) => monthKeyOf(d)), current);
}

/** То же по готовым ключам «YYYY-MM» (0.19.6: месяцы считает БД). */
export function sortPeriods(months: string[], current: string): string[] {
  const set = new Set<string>([current, ...months.filter((m) => /^\d{4}-\d{2}$/.test(m))]);
  return [...set].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}
