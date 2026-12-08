// «Звонки» (0.17.0): группы по дате и перенос. Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, callGroup, daysWord, overdueDays, weekEnd } from "../../src/lib/calls";

test("addDays — через конец месяца и года, назад", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2026-12-08", 7), "2026-12-15");
  assert.equal(addDays("2026-12-01", -1), "2026-11-30");
});

test("weekEnd — воскресенье текущей недели (неделя с понедельника)", () => {
  assert.equal(weekEnd("2026-12-07"), "2026-12-13"); // понедельник
  assert.equal(weekEnd("2026-12-10"), "2026-12-13"); // четверг
  assert.equal(weekEnd("2026-12-13"), "2026-12-13"); // воскресенье
  assert.equal(weekEnd("2026-12-28"), "2027-01-03"); // через Новый год
});

test("callGroup — просрочено, сегодня, завтра, на этой неделе, позже", () => {
  const today = "2026-12-08"; // вторник
  assert.equal(callGroup("2026-12-01", today), "overdue");
  assert.equal(callGroup("2026-12-07", today), "overdue");
  assert.equal(callGroup("2026-12-08", today), "today");
  assert.equal(callGroup("2026-12-09", today), "tomorrow");
  assert.equal(callGroup("2026-12-10", today), "week");
  assert.equal(callGroup("2026-12-13", today), "week");
  assert.equal(callGroup("2026-12-14", today), "later");
  assert.equal(callGroup("2027-03-01", today), "later");
});

test("callGroup — в субботу и воскресенье «На этой неделе» почти пусто", () => {
  assert.equal(callGroup("2026-12-13", "2026-12-12"), "tomorrow"); // сб → вс
  assert.equal(callGroup("2026-12-14", "2026-12-13"), "tomorrow"); // вс → пн
  assert.equal(callGroup("2026-12-15", "2026-12-13"), "later");
});

test("overdueDays и daysWord", () => {
  assert.equal(overdueDays("2026-12-08", "2026-12-08"), 0);
  assert.equal(overdueDays("2026-12-09", "2026-12-08"), 0);
  assert.equal(overdueDays("2026-12-07", "2026-12-08"), 1);
  assert.equal(overdueDays("2026-11-28", "2026-12-08"), 10);
  assert.equal(overdueDays("2026-03-28", "2026-03-30"), 2); // переход на летнее время не влияет (UTC)
  assert.deepEqual([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111].map(daysWord), [
    "1 день", "2 дня", "4 дня", "5 дней", "11 дней", "12 дней", "14 дней", "21 день", "22 дня", "25 дней", "101 день", "111 дней",
  ]);
});
