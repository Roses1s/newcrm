// Справочник городов (0.18.0): нормализация, однозначное совпадение,
// подсказки, начальный список.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { cityKey, uniqueCityMatcher } from "../../prisma/cities-core";
import { loadCitySeed } from "../../prisma/cities-seed";
import { matchCities, uniqueCity } from "../../src/lib/city-match";
import { cityRowMatches, groupSpellings, orderStats, statsByCity, type ScreenStop } from "../../src/lib/city-screen";
import { searchWords } from "../../src/lib/carrier-trips";
import type { CityOption } from "../../src/lib/types";

const seed = loadCitySeed();
const options: CityOption[] = seed.map(([name, region, fias, , , population]) => ({
  id: fias ?? name,
  name,
  region,
  population,
  aliases: [],
}));
const names = (list: CityOption[]) => list.map((c) => `${c.name}${c.region ? ` (${c.region})` : ""}`);

test("начальный список: 1117 городов, ФИАС уникален, названия без «г»", () => {
  assert.equal(seed.length, 1117);
  const fias = seed.map((r) => r[2]);
  assert.ok(fias.every(Boolean));
  assert.equal(new Set(fias).size, fias.length);
  assert.ok(seed.every(([name]) => name && !/^г\s/.test(name)));
  const msk = seed.find((r) => r[0] === "Москва");
  assert.ok(msk && msk[1] === null && msk[3] && msk[4] && (msk[5] ?? 0) > 10_000_000);
  assert.deepEqual(seed.find((r) => r[0] === "Майкоп")?.[1], "Респ Адыгея");
  assert.deepEqual(seed.find((r) => r[0] === "Чебоксары")?.[1], "Чувашская Респ");
  assert.deepEqual(seed.find((r) => r[0] === "Сургут")?.[1], "Ханты-Мансийский АО — Югра");
});

test("uniqueCityMatcher — только однозначное название", () => {
  const cities = seed.map(([name], i) => ({ id: String(i), name, nameKey: cityKey(name) }));
  const match = uniqueCityMatcher(cities);
  assert.equal(match("г. москва")?.name, "Москва");
  assert.equal(match("КОРОЛЕВ")?.name, "Королёв");
  assert.equal(match("Кировск"), null, "Кировск — в двух областях");
  assert.equal(match("Мой склад"), null);
  assert.equal(match(""), null);
  assert.equal(match(null), null);
});

test("matchCities — начало названия, крупные выше, регион вторым словом", () => {
  assert.equal(matchCities(options, "мос")[0].name, "Москва");
  assert.equal(matchCities(options, "санкт")[0].name, "Санкт-Петербург");
  assert.equal(matchCities(options, "г. казань")[0].name, "Казань");
  assert.equal(matchCities(options, "королев")[0].name, "Королёв");
  // Начало слова в названии: «новгород» → Нижний и Великий Новгород.
  const ng = names(matchCities(options, "новгород"));
  assert.ok(ng.some((n) => n.startsWith("Нижний Новгород")) && ng.some((n) => n.startsWith("Великий Новгород")), ng.join(", "));
  // Два Кировска — оба, с регионами; уточнение регионом оставляет один.
  assert.deepEqual(names(matchCities(options, "кировск")).slice(0, 2).sort(), ["Кировск (Ленинградская обл)", "Кировск (Мурманская обл)"]);
  assert.deepEqual(names(matchCities(options, "кировск мурм")), ["Кировск (Мурманская обл)"]);
  assert.ok(matchCities(options, "а").length <= 8);
  assert.deepEqual(matchCities(options, "  "), []);
  assert.deepEqual(matchCities(options, "zzz"), []);
});

test("uniqueCity — то же правило, что у сервера", () => {
  assert.equal(uniqueCity(options, "москва")?.name, "Москва");
  assert.equal(uniqueCity(options, "Кировск"), null);
  assert.equal(uniqueCity(options, "Мой склад"), null);
});

test("другие написания (0.18.1): «питер» находит Санкт-Петербург и связывается сам", () => {
  const withAlias = options.map((c) => (c.name === "Санкт-Петербург" ? { ...c, aliases: ["Питер", "СПб"] } : c));
  assert.equal(matchCities(withAlias, "питер")[0].name, "Санкт-Петербург");
  assert.equal(matchCities(withAlias, "спб")[0].name, "Санкт-Петербург");
  // Название важнее написания: «пит» — сначала города, начинающиеся на «Пит…»
  const pit = matchCities(withAlias, "пит").map((c) => c.name);
  assert.equal(pit[0], "Питкяранта", pit.join(", "));
  assert.ok(pit.includes("Санкт-Петербург"), pit.join(", "));
  assert.equal(uniqueCity(withAlias, "г. Питер")?.name, "Санкт-Петербург");
  assert.equal(uniqueCity(withAlias, "Москва")?.name, "Москва");
});

const stop = (city: string | null, cityId: string | null, number: number, createdAt: string, canOpen = true): ScreenStop => ({
  city,
  cityId,
  order: { id: `o${number}`, number, createdAt, canOpen },
});

test("groupSpellings — написания без города справочника одной строкой", () => {
  const rows = groupSpellings([
    stop("Питер", null, 1, "2026-10-01T00:00:00.000Z"),
    stop("г. питер", null, 2, "2026-11-01T00:00:00.000Z"),
    stop("Питер", null, 3, "2026-09-01T00:00:00.000Z", false),
    stop("Питер", null, 3, "2026-09-01T00:00:00.000Z", false), // две точки одной заявки
    stop("Шушары", null, 4, "2026-12-01T00:00:00.000Z"),
    stop("Москва", "msk", 5, "2026-12-02T00:00:00.000Z"),
    stop("  ", null, 6, "2026-12-02T00:00:00.000Z"),
  ]);
  assert.equal(rows.length, 2);
  const [piter, shu] = rows;
  assert.equal(piter.key, "питер");
  assert.equal(piter.name, "Питер"); // самое частое
  assert.deepEqual(piter.variants, ["Питер", "питер"]);
  assert.equal(piter.orderCount, 3);
  assert.equal(piter.lastOrderAt, "2026-11-01T00:00:00.000Z");
  assert.deepEqual(piter.orders, [
    { number: 3, canOpen: false },
    { number: 2, canOpen: true },
    { number: 1, canOpen: true },
  ]);
  assert.equal(shu.name, "Шушары");
  assert.equal(shu.orderCount, 1);
});

test("statsByCity и orderStats — заявки города справочника", () => {
  const m = statsByCity([
    stop("Москва", "msk", 1, "2026-10-01T00:00:00.000Z"),
    stop("Москва", "msk", 1, "2026-10-01T00:00:00.000Z"),
    stop("Москва", "msk", 7, "2026-12-01T00:00:00.000Z"),
    stop("Тула", null, 8, "2026-12-01T00:00:00.000Z"),
  ]);
  assert.deepEqual([...m.keys()], ["msk"]);
  assert.equal(m.get("msk")?.orderCount, 2);
  assert.equal(m.get("msk")?.lastOrderAt, "2026-12-01T00:00:00.000Z");
  assert.deepEqual(orderStats([]), { orderCount: 0, lastOrderAt: null, orders: [] });
});

test("cityRowMatches — поиск по названию, региону и написаниям", () => {
  assert.equal(cityRowMatches(["Кировск", "Мурманская обл", "Хибины"], searchWords("кировск мурм")), true);
  assert.equal(cityRowMatches(["Санкт-Петербург", null, "Питер"], searchWords("питер")), true);
  assert.equal(cityRowMatches(["Королёв", "Московская обл"], searchWords("королев")), true);
  assert.equal(cityRowMatches(["Тула"], searchWords("тверь")), false);
  assert.equal(cityRowMatches(["Тула"], []), true);
});
