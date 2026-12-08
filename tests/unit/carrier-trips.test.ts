// Справочник направлений (0.17.3): города, маршрут рейса, группировка.
// Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDirections, cityKey, cityLabel, searchWords, tripMatches, tripRoute } from "../../src/lib/carrier-trips";
import type { CarrierTrip } from "../../src/lib/types";

const trip = (p: Partial<CarrierTrip>): CarrierTrip => ({
  orderId: "o" + (p.number ?? 1),
  number: 1,
  createdAt: "2026-11-01T10:00:00.000Z",
  from: "Москва",
  to: "Казань",
  via: [],
  carrierId: "c1",
  carrierName: "ООО «Магистраль»",
  vehicleType: "Тент",
  weightTons: 20,
  rate: 85000,
  vat: "VAT22",
  rateNet: 69672.13,
  canOpen: true,
  ...p,
});

test("cityLabel и cityKey — «г.», регистр, «ё», пробелы", () => {
  assert.equal(cityLabel("  г. Москва "), "Москва");
  assert.equal(cityLabel("г Москва"), "Москва");
  assert.equal(cityLabel("город  Королёв"), "Королёв");
  assert.equal(cityLabel("Гусь-Хрустальный"), "Гусь-Хрустальный"); // «г» в начале слова — не префикс
  assert.equal(cityKey("г. Королёв"), cityKey("КОРОЛЕВ"));
  assert.equal(cityLabel(null), "");
});

test("tripRoute — первая загрузка → последняя выгрузка, остальное — через", () => {
  assert.deepEqual(
    tripRoute([
      { kind: "UNLOADING", position: 1, city: "Казань" },
      { kind: "LOADING", position: 0, city: "г. Москва" },
      { kind: "UNLOADING", position: 0, city: "Владимир" },
      { kind: "LOADING", position: 1, city: "Тверь" },
    ]),
    { from: "Москва", to: "Казань", via: ["Тверь", "Владимир"] },
  );
  assert.deepEqual(tripRoute([{ kind: "LOADING", position: 0, city: "Москва" }, { kind: "UNLOADING", position: 0, city: "Тула" }]), {
    from: "Москва",
    to: "Тула",
    via: [],
  });
  assert.equal(tripRoute([{ kind: "LOADING", position: 0, city: "Москва" }, { kind: "UNLOADING", position: 0, city: "  " }]), null);
});

test("buildDirections — группы, последняя ставка, мин–макс, перевозчики, порядок", () => {
  const rows = buildDirections([
    trip({ number: 1, createdAt: "2026-10-01T10:00:00.000Z", rate: 70000, rateNet: 70000, vat: "NONE", carrierId: "c1" }),
    trip({ number: 2, createdAt: "2026-11-20T10:00:00.000Z", from: "г. москва", to: "КАЗАНЬ", rate: 95000, rateNet: 77868.85, carrierId: "c2" }),
    trip({ number: 3, createdAt: "2026-11-05T10:00:00.000Z", rate: 80000, rateNet: 65573.77, carrierId: "c1" }),
    trip({ number: 4, createdAt: "2026-11-30T10:00:00.000Z", from: "Тула", to: "Орёл", carrierId: null, carrierName: "ИП Петров" }),
  ]);
  assert.equal(rows.length, 2);
  const [mk, to] = rows;
  assert.equal(mk.trips.length, 3); // больше рейсов — выше, хоть Тула→Орёл и свежее
  assert.deepEqual(mk.trips.map((t) => t.number), [2, 3, 1]);
  assert.equal(mk.last.number, 2);
  assert.equal(mk.from, "г. москва"); // как в самом свежем рейсе
  assert.equal(mk.carrierCount, 2);
  assert.deepEqual([mk.minRate, mk.maxRate, mk.minNet, mk.maxNet], [70000, 95000, 65573.77, 77868.85]);
  assert.equal(to.carrierCount, 1);
  assert.equal(to.key, "тула→орел");
});

test("tripMatches — города, промежуточные, перевозчик, кузов, номер", () => {
  const t = trip({ via: ["Владимир"], number: 57 });
  assert.equal(tripMatches(t, searchWords("москва казань")), true);
  assert.equal(tripMatches(t, searchWords("владимир")), true);
  assert.equal(tripMatches(t, searchWords("магистраль тент")), true);
  assert.equal(tripMatches(t, searchWords("57")), true);
  assert.equal(tripMatches(t, searchWords("тула")), false);
  assert.equal(tripMatches(t, []), true);
});
