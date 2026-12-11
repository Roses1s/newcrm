// Деньги заявки (0.14). Ставки заказчика и перевозчика вводятся С НАЛОГОМ.
//
//   Выручка без налога    = цена заказчика / (1 + НДС заказчика)
//   Расходы без налога    = цена перевозчика / (1 + НДС перевозчика)
//                           (перевозчик «Без НДС» — вычета нет, расход = вся цена)
//   Прибыль               = выручка без налога − расходы без налога
//   Маржа                 = 75 % прибыли (при убытке — вся прибыль)
//   Издержки компании     = прибыль − маржа (25 %; при убытке — 0)
//
// С 0.15.7 маржа и прибыль считаются как в рабочем реестре (Excel): точно,
// БЕЗ промежуточных округлений, и округляются до копеек один раз в конце
// (обычным способом: от половины копейки — от нуля, как ОКРУГЛ в Excel).
// Расчёт — точными дробями в целых числах (BigInt), без ошибок float.
// Примеры (сверены с реестром):
//   80 000 и 67 000 (оба НДС 22 %): 13 000 / 1,22 = 10 655,7377… × 75 % =
//     7 991,8032… → маржа 7 991,80 ₽;
//   124 000 (НДС 22 %) и 96 000 (Без НДС): 5 639,3442… × 75 % = 4 229,5081…
//     → 4 229,51 ₽;
//   132 000 и 104 000 (оба НДС 22 %): 22 950,8196… × 75 % = 17 213,1147… →
//     17 213,11 ₽.
// «Налог исключён» (clientNet / carrierNet) показывается округлённым до копеек
// отдельно; маржу из этих округлённых чисел НЕ считаем — иначе бывает ±1 коп.
// (0.15.5 округлял маржу вверх — это давало 7 991,81 вместо 7 991,80.)
//
// Итоги маржи (0.16.0) — «по месяцам», как в реестре: в каждом месяце (по
// «Дате заявки», время CRM) точные маржи заявок складываются и округляются до
// копеек (= `=SUM(P2:P28)` листа месяца), общий итог — сумма округлённых итогов
// месяцев. Поэтому итог может отличаться от суммы строк на 1–2 копейки —
// ровно как в реестре (20 заявок авг.–дек. 2026 → 251 704,93).

import { OVERHEAD_RATE, VAT_RATES } from "@/lib/constants";
import { dayKeyOf } from "@/lib/utils";
import type { VatRate } from "@/lib/types";

export interface OrderMoneyInput {
  clientRate: number | null;
  carrierRate: number | null;
  /** Не указан — НДС 22 % (значение по умолчанию в БД). */
  clientVat?: VatRate;
  carrierVat?: VatRate;
}

export function vatRate(vat: VatRate | undefined): number {
  return VAT_RATES.find((v) => v.value === (vat ?? "VAT22"))?.rate ?? 0;
}

const kop = (rub: number) => Math.round(rub * 100);
const rub = (k: number) => k / 100;

/** Ставка в целых процентах (22 % → 22n). */
const pct = (vat: VatRate | undefined) => BigInt(Math.round(vatRate(vat) * 100));

/** Точная сумма в копейках: n / d (d > 0, дробь несократима). */
export interface MoneyFrac {
  n: bigint;
  d: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  if (a < 0n) a = -a;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

function frac(n: bigint, d: bigint): MoneyFrac {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

function addFrac(a: MoneyFrac, b: MoneyFrac): MoneyFrac {
  return frac(a.n * b.d + b.n * a.d, a.d * b.d);
}

/** num / den, округлённое до целого; половина — от нуля (как ОКРУГЛ в Excel). den > 0. */
function roundDiv(num: bigint, den: bigint): number {
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const q = (2n * abs + den) / (2n * den);
  return Number(neg ? -q : q);
}

/** Сумма без налога (цена включает налог), до копеек. */
export function withoutVat(price: number | null, vat: VatRate | undefined): number | null {
  if (price == null) return null;
  return rub(Math.round(kop(price) / (1 + vatRate(vat))));
}

export interface OrderMoney {
  /** Цена заказчика с налогом («Всего»). */
  clientTotal: number;
  clientVatAmount: number;
  clientNet: number;
  carrierTotal: number;
  carrierVatAmount: number;
  carrierNet: number;
  /** Выручка без налога − расходы без налога. */
  profit: number;
  /** Издержки компании (25 % положительной прибыли). */
  overhead: number;
  margin: number;
}

/** Полный расчёт — только если указаны обе ставки. */
export function orderMoney(o: OrderMoneyInput): OrderMoney | null {
  if (o.clientRate == null || o.carrierRate == null) return null;
  const clientTotal = kop(o.clientRate);
  const carrierTotal = kop(o.carrierRate);
  const clientNet = Math.round(clientTotal / (1 + vatRate(o.clientVat)));
  const carrierNet = Math.round(carrierTotal / (1 + vatRate(o.carrierVat)));
  const exact = exactMoney(clientTotal, carrierTotal, o);
  const profit = roundDiv(exact.profit.n, exact.profit.d);
  const margin = roundDiv(exact.margin.n, exact.margin.d);
  const overhead = profit - margin;
  return {
    clientTotal: rub(clientTotal),
    clientVatAmount: rub(clientTotal - clientNet),
    clientNet: rub(clientNet),
    carrierTotal: rub(carrierTotal),
    carrierVatAmount: rub(carrierTotal - carrierNet),
    carrierNet: rub(carrierNet),
    profit: rub(profit),
    overhead: rub(overhead),
    margin: rub(margin),
  };
}

/**
 * Точные прибыль и маржа в копейках (0.15.7): прибыль = c·100/(100+p₁) −
 * k·100/(100+p₂); маржа = 75 % прибыли (при убытке — вся прибыль).
 */
function exactMoney(clientKop: number, carrierKop: number, o: OrderMoneyInput) {
  const p1 = 100n + pct(o.clientVat);
  const p2 = 100n + pct(o.carrierVat);
  const profitNum = 100n * (BigInt(clientKop) * p2 - BigInt(carrierKop) * p1);
  const profitDen = p1 * p2;
  const share = BigInt(Math.round((1 - OVERHEAD_RATE) * 100));
  return {
    profit: frac(profitNum, profitDen),
    margin: profitNum > 0n ? frac(profitNum * share, profitDen * 100n) : frac(profitNum, profitDen),
  };
}

/** Точная (неокруглённая) маржа заявки — для итогов; нет ставки — null. */
export function exactOrderMargin(o: OrderMoneyInput): MoneyFrac | null {
  if (o.clientRate == null || o.carrierRate == null) return null;
  return exactMoney(kop(o.clientRate), kop(o.carrierRate), o).margin;
}

/** Месяц «YYYY-MM» по времени CRM — как лист месяца в реестре. */
export function monthKeyOf(at: Date | string): string {
  return dayKeyOf(at).slice(0, 7);
}

/**
 * Границы месяца «YYYY-MM» для запроса к БД (0.19.6) — с запасом в сутки с
 * каждой стороны (граница месяца по времени CRM); точный отбор — monthKeyOf.
 */
export function monthQueryRange(month: string): { gte: Date; lt: Date } {
  const [y, m] = month.split("-").map(Number);
  const DAY = 86_400_000;
  return { gte: new Date(Date.UTC(y, m - 1, 1) - DAY), lt: new Date(Date.UTC(y, m, 1) + DAY) };
}

/** Заявка для итогов: ставки, налоги и «Дата заявки». */
export type OrderForTotals = OrderMoneyInput & { createdAt: Date | string };

/** Точные маржи по месяцам: «YYYY-MM» → сумма (заявки без ставок не входят). */
export type MonthlyMargins = Record<string, MoneyFrac>;

export function exactMarginsByMonth(orders: Iterable<OrderForTotals>): MonthlyMargins {
  const out: MonthlyMargins = {};
  for (const o of orders) {
    const m = exactOrderMargin(o);
    if (!m) continue;
    const key = monthKeyOf(o.createdAt);
    out[key] = out[key] ? addFrac(out[key], m) : m;
  }
  return out;
}

/** Сложить помесячные суммы (например, нескольких клиентов). */
export function mergeMonthlyMargins(list: Iterable<MonthlyMargins | null | undefined>): MonthlyMargins {
  const out: MonthlyMargins = {};
  for (const rec of list) {
    if (!rec) continue;
    for (const [key, f] of Object.entries(rec)) out[key] = out[key] ? addFrac(out[key], f) : f;
  }
  return out;
}

/** Итог «по месяцам»: каждый месяц округляется до копеек, итоги месяцев складываются. */
export function monthlyMarginTotal(rec: MonthlyMargins): number {
  let kop = 0;
  for (const f of Object.values(rec)) kop += roundDiv(f.n, f.d);
  return rub(kop);
}

/** Итог маржи по заявкам — по правилу реестра «по месяцам» (0.16.0). */
export function totalMargin(orders: Iterable<OrderForTotals>): number {
  return monthlyMarginTotal(exactMarginsByMonth(orders));
}

/** Помесячные суммы — строками «n/d» (для передачи с сервера в браузер). */
export function monthlyToStrings(rec: MonthlyMargins): Record<string, string> {
  return Object.fromEntries(Object.entries(rec).map(([k, f]) => [k, fracToString(f)]));
}

/** Обратно из строк; некорректные записи пропускаются. */
export function monthlyFromStrings(rec: Record<string, string> | null | undefined): MonthlyMargins {
  const out: MonthlyMargins = {};
  for (const [k, v] of Object.entries(rec ?? {})) {
    const f = fracFromString(v);
    if (f && /^\d{4}-\d{2}$/.test(k)) out[k] = f;
  }
  return out;
}

/** Рубли из точной суммы (до копеек, половина — от нуля). */
export function fracToRub(f: MoneyFrac): number {
  return rub(roundDiv(f.n, f.d));
}

/** Точная сумма — строкой «n/d» (для передачи с сервера в браузер). */
export function fracToString(f: MoneyFrac): string {
  return `${f.n}/${f.d}`;
}

/** Обратно из «n/d»; некорректная строка — null. */
export function fracFromString(s: string | null | undefined): MoneyFrac | null {
  const m = /^(-?\d+)\/(\d+)$/.exec(s ?? "");
  if (!m || m[2] === "0") return null;
  return frac(BigInt(m[1]), BigInt(m[2]));
}

/** Маржа заявки (после НДС и издержек) — только если указаны обе ставки. */
export function orderMargin(o: OrderMoneyInput): number | null {
  return orderMoney(o)?.margin ?? null;
}
