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

import { OVERHEAD_RATE, VAT_RATES } from "@/lib/constants";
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
  // Точная прибыль в копейках — дробь profitNum / profitDen (0.15.7):
  // c·100/(100+p₁) − k·100/(100+p₂).
  const p1 = 100n + pct(o.clientVat);
  const p2 = 100n + pct(o.carrierVat);
  const profitNum = 100n * (BigInt(clientTotal) * p2 - BigInt(carrierTotal) * p1);
  const profitDen = p1 * p2;
  const profit = roundDiv(profitNum, profitDen);
  // Маржа = 75 % точной прибыли, одно округление в конце; при убытке — вся прибыль.
  const share = BigInt(Math.round((1 - OVERHEAD_RATE) * 100));
  const margin = profitNum > 0n ? roundDiv(profitNum * share, profitDen * 100n) : profit;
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

/** Маржа заявки (после НДС и издержек) — только если указаны обе ставки. */
export function orderMargin(o: OrderMoneyInput): number | null {
  return orderMoney(o)?.margin ?? null;
}
