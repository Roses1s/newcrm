// Проверка черновика формы «Новая заявка» (0.15.6) без браузера.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ORDER_DRAFT_TTL_MS,
  clearOrderDraft,
  emptyOrderDraft,
  isEmptyOrderDraft,
  loadOrderDraft,
  orderDraftKey,
  purgeOrderDrafts,
  saveOrderDraft,
  type DraftStorage,
} from "../../src/lib/order-draft";

/** localStorage в памяти. */
function memoryStorage(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

const T0 = Date.UTC(2026, 11, 3, 11, 0, 0);
const filled = () => ({
  ...emptyOrderDraft("2026-12-03", "lead1"),
  loading: { city: "Москва", cityId: "city-msk", street: "ул. Ленина, 1", contact: "Алексей 8-964-270-30-40" },
  unloading: { city: "Череповец", cityId: "", street: "Окружная улица, 2с2", contact: "Татьяна 8-981-425-75-07" },
  createdTime: "09:30",
  loadingDate: "2026-09-11",
  unloadingDate: "2026-09-21",
  carrierName: 'ООО ТК "ВИКРОН"',
  carrierInn: "4312156120",
  carrierContact: "Федяков Виталий +7 (922) 958 83 32",
  carrierEmail: "mexanik1@mail.ru",
});

test("черновик сохраняется и восстанавливается полностью", () => {
  const s = memoryStorage();
  const key = orderDraftKey("u1", "lead1");
  saveOrderDraft(s, key, filled(), T0);
  const d = loadOrderDraft(s, key, T0 + 60_000);
  assert.deepEqual(d, { savedAt: T0, fields: filled() });
});

test("срок — 5 минут с последнего изменения", () => {
  assert.equal(ORDER_DRAFT_TTL_MS, 5 * 60 * 1000);
  const s = memoryStorage();
  const key = orderDraftKey("u1");
  saveOrderDraft(s, key, filled(), T0);
  assert.ok(loadOrderDraft(s, key, T0 + ORDER_DRAFT_TTL_MS), "ровно 5 минут — ещё есть");
  assert.equal(loadOrderDraft(s, key, T0 + ORDER_DRAFT_TTL_MS + 1), null, "позже — нет");
  assert.equal(s.map.size, 0, "просроченный удалён из хранилища");
  // Новое изменение продлевает срок.
  saveOrderDraft(s, key, filled(), T0);
  saveOrderDraft(s, key, { ...filled(), carrierName: "ИП Иванов" }, T0 + 4 * 60_000);
  assert.equal(loadOrderDraft(s, key, T0 + 8 * 60_000)?.fields.carrierName, "ИП Иванов");
});

test("очистка удаляет черновик", () => {
  const s = memoryStorage();
  const key = orderDraftKey("u1");
  saveOrderDraft(s, key, filled(), T0);
  clearOrderDraft(s, key);
  assert.equal(loadOrderDraft(s, key, T0), null);
});

test("у каждого пользователя и клиента — свой черновик", () => {
  const keys = new Set([orderDraftKey("u1"), orderDraftKey("u2"), orderDraftKey("u1", "lead1"), orderDraftKey("u1", "lead2")]);
  assert.equal(keys.size, 4);
  const s = memoryStorage();
  saveOrderDraft(s, orderDraftKey("u1", "lead1"), filled(), T0);
  assert.equal(loadOrderDraft(s, orderDraftKey("u2", "lead1"), T0), null);
  assert.equal(loadOrderDraft(s, orderDraftKey("u1", "lead2"), T0), null);
});

test("просроченные и повреждённые черновики вычищаются, чужие ключи не трогаются", () => {
  const s = memoryStorage();
  saveOrderDraft(s, orderDraftKey("u1"), filled(), T0);
  saveOrderDraft(s, orderDraftKey("u2"), filled(), T0 + 4 * 60_000);
  s.setItem(orderDraftKey("u3"), "{не json");
  s.setItem("sidebar", "open");
  purgeOrderDrafts(s, T0 + 6 * 60_000);
  assert.deepEqual([...s.map.keys()].sort(), [orderDraftKey("u2"), "sidebar"].sort());
  assert.equal(loadOrderDraft(s, orderDraftKey("u3"), T0), null);
});

test("пустая форма и недоступное хранилище", () => {
  const empty = emptyOrderDraft("2026-12-03");
  assert.ok(isEmptyOrderDraft(emptyOrderDraft("2026-12-03"), empty));
  assert.ok(!isEmptyOrderDraft({ ...empty, carrierInn: "1" }, empty));
  const broken: DraftStorage = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("denied");
    },
    key: () => null,
    length: 0,
  };
  assert.doesNotThrow(() => saveOrderDraft(broken, "k", filled(), T0));
  assert.equal(loadOrderDraft(broken, "k", T0), null);
  assert.doesNotThrow(() => clearOrderDraft(broken, "k"));
});

test("черновик до 0.18.0 (без cityId) читается: город справочника не выбран", () => {
  const s = memoryStorage();
  const key = orderDraftKey("u1", "lead1");
  const old = { ...filled(), loading: { city: "Москва", street: "", contact: "" } };
  s.setItem(key, JSON.stringify({ savedAt: T0, fields: old }));
  const d = loadOrderDraft(s, key, T0 + 1000);
  assert.deepEqual(d?.fields.loading, { city: "Москва", cityId: "", street: "", contact: "" });
});

test("время заявки (0.19.14): пусто по умолчанию; старый черновик без времени — пусто", () => {
  assert.equal(emptyOrderDraft("2026-12-03").createdTime, "");
  const s = memoryStorage();
  const key = orderDraftKey("u1", "lead1");
  const { createdTime: _omit, ...old } = filled();
  void _omit;
  s.setItem(key, JSON.stringify({ savedAt: T0, fields: old }));
  assert.equal(loadOrderDraft(s, key, T0 + 1000)?.fields.createdTime, "");
});
