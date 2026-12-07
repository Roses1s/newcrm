// Итоги по месяцам для «Аналитики» (0.16.0). Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMonthlyStats, marginPercent, monthLabel, parseMonthKey, sumMonthlyStats } from "../../src/lib/monthly-stats";
import type { OrderForTotals } from "../../src/lib/order-money";

const at = (month: string, day = 5) => `${month}-${String(day).padStart(2, "0")}T09:00:00Z`;

test("строки по месяцам — новые сверху, заявки без ставок считаются в «Заявок» и обороте", () => {
  const orders: OrderForTotals[] = [
    { clientRate: 16000, carrierRate: 7000, createdAt: at("2026-12") },
    { clientRate: 63000, carrierRate: 46000, carrierVat: "NONE", createdAt: at("2026-12", 4) },
    { clientRate: 86000, carrierRate: 64000, carrierVat: "NONE", createdAt: at("2026-08") },
    { clientRate: 10000, carrierRate: null, createdAt: at("2026-12", 9) },
  ];
  const rows = buildMonthlyStats(orders);
  assert.deepEqual(rows, [
    { month: "2026-12", label: "Декабрь 2026", count: 3, turnover: 89000, margin: 9762.3 },
    { month: "2026-08", label: "Август 2026", count: 1, turnover: 86000, margin: 4868.85 },
  ]);
  assert.deepEqual(sumMonthlyStats(rows), { count: 4, turnover: 175000, margin: 14631.15 });
  assert.equal(marginPercent(9762.3, 89000), 11);
  assert.equal(marginPercent(4868.85, 86000), 5.7);
  assert.equal(marginPercent(100, 0), null);
});

test("подписи и разбор месяца", () => {
  assert.equal(monthLabel("2026-01"), "Январь 2026");
  assert.equal(monthLabel("2026-12"), "Декабрь 2026");
  assert.equal(parseMonthKey("2026-12"), "2026-12");
  assert.equal(parseMonthKey("2026-13"), null);
  assert.equal(parseMonthKey("12-2026"), null);
  assert.equal(parseMonthKey(undefined), null);
});
