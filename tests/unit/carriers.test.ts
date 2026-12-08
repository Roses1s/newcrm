// Справочник перевозчиков (0.17.2): объединение из заявок и привязка заявок.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { carrierMatcher, carrierNameKey, mergeCarriersFromOrders, validInn } from "../../prisma/carriers-core";

const o = (
  carrierName: string | null,
  carrierInn: string | null,
  createdAt: string,
  carrierContact: string | null = null,
  carrierEmail: string | null = null,
) => ({ carrierName, carrierInn, carrierContact, carrierEmail, createdAt });

test("carrierNameKey и validInn", () => {
  assert.equal(carrierNameKey("ООО «Магистраль»"), carrierNameKey(' ооо  "МАГИСТРАЛЬ" '));
  assert.equal(carrierNameKey("Ёлка"), "елка");
  assert.equal(carrierNameKey(null), "");
  assert.equal(validInn("77 0123 4567"), "7701234567");
  assert.equal(validInn("123"), null);
  assert.equal(validInn(""), null);
});

test("mergeCarriersFromOrders — по ИНН, поля из самой свежей заявки", () => {
  const list = mergeCarriersFromOrders([
    o("ООО «Старое имя»", "7701234567", "2026-09-01", "Олег", "OLD@mail.ru"),
    o("ООО «Новое имя»", "7701234567", "2026-11-01", null, "new@mail.ru"),
    o("ИП Петров", null, "2026-10-01", "Пётр"),
    o("ИП  Петров", null, "2026-11-05"), // свежее — его название (пробелы схлопнуты)
    o(null, null, "2026-11-06"),
    o("", "123", "2026-11-07"), // без названия и с неверным ИНН — пропуск
  ]);
  assert.deepEqual(list, [
    { name: "ИП Петров", nameKey: "ип петров", inn: null, contact: "Пётр", email: null },
    { name: "ООО «Новое имя»", nameKey: "ооо новое имя", inn: "7701234567", contact: "Олег", email: "new@mail.ru" },
  ]);
});

test("mergeCarriersFromOrders — заявка без ИНН присоединяется к единственному с ИНН", () => {
  const list = mergeCarriersFromOrders([
    o("ООО «Магистраль»", "7701234567", "2026-11-01"),
    o("ООО Магистраль", null, "2026-10-01", "Олег", "o@m.ru"),
    // Два разных «Ромашки» с ИНН — заявка без ИНН остаётся отдельной записью.
    o("Ромашка", "500100732259", "2026-11-01"),
    o("Ромашка", "7707083893", "2026-11-02"),
    o("Ромашка", null, "2026-11-03"),
  ]);
  assert.equal(list.length, 4);
  const mag = list.find((c) => c.inn === "7701234567");
  assert.deepEqual(mag, { name: "ООО «Магистраль»", nameKey: "ооо магистраль", inn: "7701234567", contact: "Олег", email: "o@m.ru" });
  assert.equal(list.filter((c) => c.nameKey === "ромашка" && !c.inn).length, 1);
});

test("carrierMatcher — ИНН, затем название", () => {
  const match = carrierMatcher([
    { id: "a", nameKey: "ооо магистраль", inn: "7701234567" },
    { id: "b", nameKey: "ип петров", inn: null },
    { id: "c", nameKey: "ромашка", inn: "500100732259" },
    { id: "d", nameKey: "ромашка", inn: "7707083893" },
  ]);
  assert.equal(match({ carrierName: "что угодно", carrierInn: "7701234567" }), "a");
  assert.equal(match({ carrierName: "ООО «Магистраль»", carrierInn: null }), "a");
  assert.equal(match({ carrierName: "ИП Петров", carrierInn: "" }), "b");
  assert.equal(match({ carrierName: "Ромашка", carrierInn: null }), null); // двое с ИНН — неоднозначно
  assert.equal(match({ carrierName: "Неизвестный", carrierInn: "1234567890" }), null);
  assert.equal(match({ carrierName: null, carrierInn: null }), null);
});
