// Время CRM (0.19.14): Челябинск, UTC+5 — смещение, «ЧЧ:ММ» и момент по дню и времени.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_TIME_ZONE, APP_TZ_OFFSET_MIN, crmMoment, dayKeyOf, timeKeyOf } from "../../src/lib/utils";

test("время CRM — Челябинск, UTC+5 круглый год", () => {
  assert.equal(APP_TIME_ZONE, "Asia/Yekaterinburg");
  // Смещение совпадает с базой часовых поясов зимой и летом (летнего времени нет).
  for (const iso of ["2026-01-15T12:00:00Z", "2026-07-15T12:00:00Z", "2026-12-31T23:30:00Z"]) {
    const d = new Date(iso);
    const local = new Date(d.toLocaleString("sv-SE", { timeZone: APP_TIME_ZONE }).replace(" ", "T") + "Z");
    assert.equal((local.getTime() - d.getTime()) / 60_000, APP_TZ_OFFSET_MIN, iso);
  }
});

test("день и время момента — по Челябинску", () => {
  assert.equal(timeKeyOf("2026-12-02T09:05:00Z"), "14:05");
  assert.equal(dayKeyOf("2026-11-30T19:30:00Z"), "2026-12-01"); // 00:30 1 декабря
  assert.equal(timeKeyOf("2026-11-30T19:30:00Z"), "00:30");
  assert.equal(dayKeyOf("2026-11-30T18:59:00Z"), "2026-11-30");
});

test("момент по дню и времени CRM", () => {
  assert.equal(crmMoment("2026-12-02", "14:05").toISOString(), "2026-12-02T09:05:00.000Z");
  assert.equal(crmMoment("2026-12-01", "00:30").toISOString(), "2026-11-30T19:30:00.000Z");
  assert.equal(crmMoment("2026-12-02", "14:05:12.345").toISOString(), "2026-12-02T09:05:12.345Z");
  // Туда и обратно.
  const at = crmMoment("2026-03-08", "23:59");
  assert.equal(dayKeyOf(at), "2026-03-08");
  assert.equal(timeKeyOf(at), "23:59");
});
