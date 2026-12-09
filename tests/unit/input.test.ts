// Общие помощники ввода src/lib/input.ts (0.19.11).
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { InputError, cleanName, squish } from "../../src/lib/input";

const rule = { max: 5, empty: "Введите название", tooLong: "Не длиннее 5" };

test("squish: схлопывает пробелы и обрезает края, не строка → пусто", () => {
  assert.equal(squish("  Новый \t\n лид  "), "Новый лид");
  assert.equal(squish(42), "");
  assert.equal(squish(null), "");
});

test("cleanName: пустое, слишком длинное, нормальное", () => {
  assert.deepEqual(cleanName("   ", rule), { error: "Введите название" });
  assert.deepEqual(cleanName(undefined, rule), { error: "Введите название" });
  assert.deepEqual(cleanName("абвгде", rule), { error: "Не длиннее 5" });
  assert.equal(cleanName("  аб   вг ", rule), "аб вг");
});

test("InputError — это Error, отличимый через instanceof", () => {
  const e = new InputError("Некорректное поле");
  assert.ok(e instanceof Error && e instanceof InputError);
  assert.equal(e.message, "Некорректное поле");
  assert.ok(!(new Error("x") instanceof InputError));
});
