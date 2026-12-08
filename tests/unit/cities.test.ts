// Справочник городов (0.18.0): нормализация, однозначное совпадение,
// подсказки, начальный список.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { cityKey, uniqueCityMatcher } from "../../prisma/cities-core";
import { loadCitySeed } from "../../prisma/cities-seed";
import { matchCities, uniqueCity } from "../../src/lib/city-match";
import type { CityOption } from "../../src/lib/types";

const seed = loadCitySeed();
const options: CityOption[] = seed.map(([name, region, fias, , , population]) => ({
  id: fias ?? name,
  name,
  region,
  population,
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
