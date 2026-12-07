// safe(): понятные сообщения при сбое server action (0.15.6).
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { ACTION_FAILED, ACTION_STALE, safe } from "../../src/lib/safe-action";

test("страница старой версии сайта — «Сайт обновился…»", async () => {
  const stale = safe(async () => {
    throw new UnrecognizedActionError('Server Action "abc" was not found on the server.');
  });
  assert.deepEqual(await stale(), { ok: false, error: ACTION_STALE });
  const byText = safe(async () => {
    throw new Error('Server Action "abc" was not found on the server. \nRead more: …');
  });
  assert.deepEqual(await byText(), { ok: false, error: ACTION_STALE });
});

test("прочие сбои — «Не удалось связаться с сервером…»", async () => {
  const fail = safe(async () => {
    throw new TypeError("Failed to fetch");
  });
  assert.deepEqual(await fail(), { ok: false, error: ACTION_FAILED });
});

test("обычный ответ проходит без изменений", async () => {
  const ok = safe(async (x: number) => ({ ok: true, x }));
  assert.deepEqual(await ok(5), { ok: true, x: 5 });
});
