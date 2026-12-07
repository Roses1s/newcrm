// Деньги заявки (0.14). Ставки заказчика и перевозчика вводятся С НАЛОГОМ.
//
//   Выручка без налога    = цена заказчика / (1 + НДС заказчика)
//   Расходы без налога    = цена перевозчика / (1 + НДС перевозчика)
//                           (перевозчик «Без НДС» — вычета нет, расход = вся цена)
//   Прибыль               = выручка без налога − расходы без налога
//   Маржа                 = 75 % прибыли, копейки — всегда в большую
//                           сторону (с 0.15.5; если прибыль положительная)
//   Издержки компании     = прибыль − маржа (25 %; при убытке — 0)
//
// Пример: 132 000 (НДС 22 %) и 104 000 (НДС 22 %) →
//   108 196,72 − 85 245,90 = 22 950,82; 75 % = 17 213,115 → маржа 17 213,12 ₽,
//   издержки 5 737,70. 124 000 (НДС 22 %) и 96 000 (Без НДС) → 5 639,34 →
//   маржа 4 229,51 ₽ (до 0.15.5 было 4 229,50).
// «Налог исключён» округляется до копеек обычным способом.
// Все расчёты — в копейках (целые числа), без ошибок округления.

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
  const profit = clientNet - carrierNet;
  // Маржа — копейки в большую сторону (0.15.5); издержки — остаток.
  const margin = profit > 0 ? Math.ceil(profit * (1 - OVERHEAD_RATE)) : profit;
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
