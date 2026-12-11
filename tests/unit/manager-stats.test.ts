// «Аналитика → По менеджерам» (0.17.1). Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildManagerStats, NO_MANAGER_ROW, periodOptions, sortPeriods, sumManagerStats } from "../../src/lib/monthly-stats";
import { monthKeyOf, monthQueryRange } from "../../src/lib/order-money";

const at = (month: string, day = 5) => `${month}-${String(day).padStart(2, "0")}T09:00:00Z`;
const people = [
  { id: "m1", name: "Анна", isActive: true },
  { id: "m2", name: "Борис", isActive: true },
  { id: "m3", name: "Вера", isActive: false },
  { id: "m4", name: "Глеб", isActive: false },
];
// 4 × (130 000 / 100 000, перевозчик без НДС) в одном месяце: итог месяца 19 672,13 (реестр),
// а у каждого из двух менеджеров по 9 836,07 — сумма колонки 19 672,14.
const reg = (managerId: string | null, month = "2026-12") => ({ managerId, clientRate: 130000, carrierRate: 100000, carrierVat: "NONE" as const, createdAt: at(month) });

test("месяц: строки по менеджерам, «Итого» = итог месяца как в реестре", () => {
  const orders = [reg("m1"), reg("m1"), reg("m2"), reg("m2"), reg("m2", "2026-11"), { managerId: "m1", clientRate: 5000, carrierRate: null, createdAt: at("2026-12") }];
  const leads = [{ managerId: "m1", createdAt: at("2026-12", 1) }, { managerId: "m2", createdAt: at("2026-11") }, { managerId: "m3", createdAt: at("2026-12", 2) }];
  const { rows, total } = buildManagerStats(orders, leads, people, "2026-12");
  assert.deepEqual(rows.map((r) => [r.name, r.count, r.turnover, r.margin, r.newLeads]), [
    ["Анна", 3, 265000, 9836.07, 1],
    ["Борис", 2, 260000, 9836.07, 0],
    ["Вера (отключён)", 0, 0, 0, 1], // отключённая — показана, потому что есть новый лид
  ]);
  assert.deepEqual(total, { count: 5, turnover: 525000, margin: 19672.13, newLeads: 2 });
  assert.equal(sumManagerStats(rows).margin, 19672.14); // поэтому подпись «может отличаться на копейки»
});

test("за всё время: маржа менеджера — по месяцам; «Итого» = сумма итогов месяцев", () => {
  const orders = [reg("m1"), reg("m1"), reg("m2"), reg("m2"), reg("m2", "2026-11")];
  const { rows, total } = buildManagerStats(orders, [], people, null);
  // Борис: декабрь 9 836,07 + ноябрь 4 918,03 = 14 754,10
  assert.deepEqual(rows.map((r) => [r.managerId, r.count, r.margin]), [["m2", 3, 14754.1], ["m1", 2, 9836.07]]);
  assert.deepEqual(total, { count: 5, turnover: 650000, margin: 19672.13 + 4918.03, newLeads: 0 });
});

test("пустой месяц: активные с нулями, отключённые без данных скрыты", () => {
  const { rows, total } = buildManagerStats([reg("m4", "2026-10")], [], people, "2026-12");
  assert.deepEqual(rows.map((r) => r.name), ["Анна", "Борис"]);
  assert.deepEqual(total, { count: 0, turnover: 0, margin: 0, newLeads: 0 });
});

test("periodOptions — месяцы с данными и текущий, новые сверху, без повторов, месяц по времени CRM", () => {
  // 31.08 22:30 UTC — это уже 1 сентября по Челябинску (03:30).
  assert.deepEqual(periodOptions([at("2026-09"), at("2026-11"), at("2026-09", 20), "2026-08-31T22:30:00Z"], "2026-12"), ["2026-12", "2026-11", "2026-09"]);
  assert.deepEqual(periodOptions([], "2027-01"), ["2027-01"]);
});

test("клиенты в отказе (0.19.1): строка «Без менеджера» — последней, входит в «Итого»", () => {
  const orders = [reg("m1"), reg(null), reg(null), reg("m2")];
  const leads = [{ managerId: null, createdAt: at("2026-12", 3) }, { managerId: "m2", createdAt: at("2026-12", 4) }];
  const { rows, total } = buildManagerStats(orders, leads, people, "2026-12");
  assert.deepEqual(rows.map((r) => [r.managerId, r.name, r.count, r.newLeads]), [
    ["m1", "Анна", 1, 0],
    ["m2", "Борис", 1, 1],
    [NO_MANAGER_ROW, "Без менеджера", 2, 1],
  ]);
  assert.equal(total.count, 4);
  assert.equal(total.margin, 19672.13);
  assert.equal(total.newLeads, 2);
  // Без отказов строки нет.
  assert.ok(!buildManagerStats([reg("m1")], [], people, "2026-12").rows.some((r) => r.managerId === NO_MANAGER_ROW));
});

test("sortPeriods (0.19.6) — ключи из БД: текущий, без повторов и мусора, новые сверху", () => {
  assert.deepEqual(sortPeriods(["2026-09", "2026-11", "2026-09", "", "2026-1"], "2026-12"), ["2026-12", "2026-11", "2026-09"]);
  assert.deepEqual(sortPeriods([], "2027-01"), ["2027-01"]);
});

test("monthQueryRange (0.19.6) — с запасом в сутки покрывает весь месяц по времени CRM", () => {
  const r = monthQueryRange("2026-12");
  // 1 декабря 00:30 по Челябинску = 30 ноября 19:30 UTC — внутри; 31 декабря 23:59:59 — тоже.
  for (const iso of ["2026-11-30T19:30:00Z", "2026-12-15T12:00:00Z", "2026-12-31T18:59:59Z"]) {
    const d = new Date(iso);
    assert.equal(monthKeyOf(d), "2026-12");
    assert.ok(d >= r.gte && d < r.lt, iso);
  }
  const jan = monthQueryRange("2027-01");
  assert.equal(jan.gte.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(jan.lt.toISOString(), "2027-02-02T00:00:00.000Z");
});
