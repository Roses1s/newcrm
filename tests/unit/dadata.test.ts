// Подсказки DaData (0.18.2): разбор ответа, кэш, суточный потолок, пауза
// после отказа, ошибки сети. Настоящая DaData не вызывается — подменный fetch.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { createDadataClient, parseDadataCities } from "../../src/lib/dadata-core";

const shushary = {
  value: "Ленинградская обл, Пушкинский р-н, поселок Шушары",
  data: {
    region_with_type: "Ленинградская обл",
    region_type: "обл",
    area_with_type: "Пушкинский р-н",
    city: null,
    settlement: "Шушары",
    settlement_type_full: "поселок",
    settlement_fias_id: "fias-shu",
    fias_id: "fias-shu",
    geo_lat: "59.8178",
    geo_lon: "30.3836",
  },
};
const town = {
  value: "Московская обл, г Химки",
  data: { region_with_type: "Московская обл", region_type: "обл", city: "Химки", city_type_full: "город", city_fias_id: "fias-him", fias_id: "fias-him", geo_lat: "55.89", geo_lon: "37.44" },
};
const msk = {
  value: "г Москва, поселение Сосенское, поселок Коммунарка",
  data: { region_with_type: "г Москва", region_type: "г", city: "Москва", city_with_type: "г Москва", settlement: "Коммунарка", settlement_type_full: "поселок", settlement_fias_id: "fias-kom", fias_id: "fias-kom" },
};

test("разбор: посёлок с районом, город, посёлок в Москве", () => {
  const items = parseDadataCities({ suggestions: [shushary, town, msk] });
  assert.deepEqual(items, [
    { fiasId: "fias-shu", name: "Шушары", region: "Ленинградская обл, Пушкинский р-н", lat: 59.8178, lon: 30.3836, kind: "поселок" },
    { fiasId: "fias-him", name: "Химки", region: "Московская обл", lat: 55.89, lon: 37.44, kind: "город" },
    { fiasId: "fias-kom", name: "Коммунарка", region: "г Москва", lat: null, lon: null, kind: "поселок" },
  ]);
});

test("разбор: город федерального значения без региона, мусор пропускается, дубли — один раз", () => {
  const spb = { data: { region_with_type: "г Санкт-Петербург", region_type: "г", city: "Санкт-Петербург", city_fias_id: "fias-spb" } };
  const items = parseDadataCities({ suggestions: [spb, spb, { data: { region_with_type: "Тверская обл" } }, { data: { city: "Безкода" } }, null, 5] });
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "Санкт-Петербург");
  assert.equal(items[0].region, null);
  assert.deepEqual(parseDadataCities(null), []);
  assert.deepEqual(parseDadataCities({ suggestions: "x" }), []);
});

type Call = { url: string; init: RequestInit };
function fakeFetch(respond: (body: Record<string, unknown>) => { status: number; json?: unknown } | Error) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = respond(JSON.parse(String(init.body)));
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

test("клиент: без ключа и короткий ввод — без запросов; запрос с ключом и границами; кэш", async () => {
  const { f, calls } = fakeFetch(() => ({ status: 200, json: { suggestions: [shushary] } }));
  const off = createDadataClient({ apiKey: "", fetch: f, log: () => {} });
  assert.equal(off.enabled, false);
  assert.deepEqual(await off.suggest("Шушары"), []);
  const c = createDadataClient({ apiKey: " k123 ", url: "http://mock/suggest", fetch: f, log: () => {} });
  assert.deepEqual(await c.suggest("шу"), []);
  assert.deepEqual(await c.suggest("г. шу"), []);
  assert.equal(calls.length, 0);
  const items = await c.suggest("  Шушары ");
  assert.equal(items[0].name, "Шушары");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://mock/suggest");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Token k123");
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.query, "Шушары");
  assert.deepEqual([body.from_bound, body.to_bound], [{ value: "city" }, { value: "settlement" }]);
  // Тот же ввод (с «г.», другим регистром) — из кэша.
  await c.suggest("г. ШУШАРЫ");
  assert.equal(calls.length, 1);
  assert.equal(c.picked("fias-shu")?.region, "Ленинградская обл, Пушкинский р-н");
  assert.equal(c.picked("нет такого"), null);
  assert.equal(c.usedToday(), 1);
});

test("клиент: суточный потолок по Москве, новый день — снова можно", async () => {
  let now = Date.parse("2026-12-03T20:00:00Z"); // 23:00 МСК
  const logs: string[] = [];
  const { f, calls } = fakeFetch(() => ({ status: 200, json: { suggestions: [] } }));
  const c = createDadataClient({ apiKey: "k", dailyLimit: 2, fetch: f, now: () => now, log: (m) => logs.push(m) });
  await c.suggest("аааа");
  await c.suggest("бббб");
  assert.deepEqual(await c.suggest("вввв"), []);
  await c.suggest("гггг");
  assert.equal(calls.length, 2);
  assert.equal(logs.filter((m) => m.includes("потолок")).length, 1, "предупреждение — один раз");
  now = Date.parse("2026-12-03T21:30:00Z"); // 00:30 МСК — новые сутки
  await c.suggest("дддд");
  assert.equal(calls.length, 3);
});

test("клиент: отказ 403 — пауза 10 минут; ошибка сети — пусто, без падения", async () => {
  let now = 1_000_000;
  let status = 403;
  const logs: string[] = [];
  const { f, calls } = fakeFetch(() => ({ status, json: { suggestions: [town] } }));
  const c = createDadataClient({ apiKey: "k", fetch: f, now: () => now, log: (m) => logs.push(m) });
  assert.deepEqual(await c.suggest("химки"), []);
  assert.ok(logs[0].includes("403"));
  await c.suggest("химки 2");
  assert.equal(calls.length, 1, "во время паузы не спрашиваем");
  now += 11 * 60 * 1000;
  status = 200;
  assert.equal((await c.suggest("химки")).length, 1);
  const broken = createDadataClient({ apiKey: "k", fetch: fakeFetch(() => new Error("timeout")).f, log: (m) => logs.push(m) });
  assert.deepEqual(await broken.suggest("химки"), []);
  assert.ok(logs.some((m) => m.includes("недоступна")));
});
