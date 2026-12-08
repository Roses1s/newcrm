// План менеджера по марже (0.19.2). Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PLAN, formatPlanPercent, parsePlanAmount, planForMonth, planProgress } from "../../src/lib/plan-core";

test("план на месяц: без записей — 300 000; запись действует с месяца и дальше", () => {
  assert.equal(DEFAULT_PLAN, 300000);
  assert.equal(planForMonth([], "2026-12"), 300000);
  const e = [
    { fromMonth: "2027-03", amount: 500000 },
    { fromMonth: "2026-12", amount: 250000 },
  ];
  assert.equal(planForMonth(e, "2026-11"), 300000); // до первой записи — стандарт
  assert.equal(planForMonth(e, "2026-12"), 250000);
  assert.equal(planForMonth(e, "2027-02"), 250000); // переходит на следующие месяцы
  assert.equal(planForMonth(e, "2027-03"), 500000);
  assert.equal(planForMonth(e, "2028-01"), 500000);
  assert.equal(planForMonth([{ fromMonth: "2026-12", amount: 0 }], "2027-01"), 0);
});

test("выполнение: процент, заполнение шкалы, цвет, остаток", () => {
  assert.deepEqual(planProgress(0, 300000), { percent: 0, fill: 0, tone: "low", left: 300000 });
  assert.deepEqual(planProgress(149999.99, 300000).tone, "low");
  assert.deepEqual(planProgress(150000, 300000), { percent: 50, fill: 50, tone: "mid", left: 150000 });
  assert.equal(planProgress(299999.99, 300000).tone, "mid");
  assert.deepEqual(planProgress(300000, 300000), { percent: 100, fill: 100, tone: "done", left: 0 });
  const over = planProgress(336000, 300000);
  assert.equal(Math.round(over.percent), 112);
  assert.equal(over.fill, 100);
  assert.equal(over.left, 0);
  assert.equal(planProgress(-5000, 300000).fill, 0); // отрицательная маржа
  assert.deepEqual(planProgress(1000, 0), { percent: 100, fill: 100, tone: "done", left: 0 }); // план 0
  assert.equal(planProgress(187450.55, 300000).left, 112549.45);
});

test("подпись процента: 99,6 % — ещё не «100 %»", () => {
  assert.equal(formatPlanPercent(0), "0 %");
  assert.equal(formatPlanPercent(62.4), "62 %");
  assert.equal(formatPlanPercent(99.6), "99 %");
  assert.equal(formatPlanPercent(100), "100 %");
  assert.equal(formatPlanPercent(112.9), "112 %");
});

test("сумма плана из ввода", () => {
  assert.equal(parsePlanAmount("300 000"), 300000);
  assert.equal(parsePlanAmount("250000,505"), 250000.51);
  assert.equal(parsePlanAmount(450000), 450000);
  assert.equal(parsePlanAmount("0"), 0);
  assert.equal(parsePlanAmount("-1"), null);
  assert.equal(parsePlanAmount("abc"), null);
  assert.equal(parsePlanAmount("1e12"), null);
  assert.equal(parsePlanAmount(""), null);
  assert.equal(parsePlanAmount("  "), null);
  assert.equal(parsePlanAmount(null), null);
});
