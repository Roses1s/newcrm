// Пересечения карточек (0.19.0): ключи сравнения ИНН, телефона и e-mail.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { emailKey, innKey, overlapKeys, phoneKey } from "../../src/lib/overlap-core";

test("ИНН: только полный (10 или 12 цифр), пробелы не мешают", () => {
  assert.equal(innKey("7701234567"), "7701234567");
  assert.equal(innKey(" 7712 345 678 "), "7712345678");
  assert.equal(innKey("770123456789"), "770123456789");
  assert.equal(innKey("77012345"), null);
  assert.equal(innKey("77012345678"), null);
  assert.equal(innKey(""), null);
  assert.equal(innKey(null), null);
});

test("телефон: последние 10 цифр, +7 и 8 — одно и то же", () => {
  const k = "9001234567";
  assert.equal(phoneKey("+7 (900) 123-45-67"), k);
  assert.equal(phoneKey("89001234567"), k);
  assert.equal(phoneKey("900 123 45 67"), k);
  assert.equal(phoneKey("+7 900 123-45"), null);
  assert.equal(phoneKey(undefined), null);
});

test("e-mail: без регистра и пробелов, без «@» — не ищем", () => {
  assert.equal(emailKey(" Logist@Test.RU "), "logist@test.ru");
  assert.equal(emailKey("logist@"), null);
  assert.equal(emailKey("logist"), null);
  assert.equal(emailKey(""), null);
});

test("overlapKeys — все три поля", () => {
  assert.deepEqual(overlapKeys({ inn: "7701234567", phone: "8 900 123 45 67", email: "A@B.ru" }), {
    inn: "7701234567",
    phone: "9001234567",
    email: "a@b.ru",
  });
  assert.deepEqual(overlapKeys({}), { inn: null, phone: null, email: null });
});
