// Маржа заявки как в рабочем реестре (0.15.7). Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exactMarginsByMonth,
  exactOrderMargin,
  fracFromString,
  fracToRub,
  fracToString,
  mergeMonthlyMargins,
  monthKeyOf,
  monthlyFromStrings,
  monthlyMarginTotal,
  monthlyToStrings,
  orderMargin,
  orderMoney,
  totalMargin,
  type OrderForTotals,
} from "../../src/lib/order-money";
import { computeTotals } from "../../src/lib/order-filters";
import type { OrderDTO, VatRate } from "../../src/lib/types";

const m = (client: number, carrier: number, clientVat: VatRate = "VAT22", carrierVat: VatRate = "VAT22") =>
  orderMargin({ clientRate: client, carrierRate: carrier, clientVat, carrierVat });

test("примеры из реестра: без промежуточных округлений, одно округление в конце", () => {
  assert.equal(m(80000, 67000), 7991.8); // 7 991,8032… (0.15.5 давал 7 991,81)
  assert.equal(m(124000, 96000, "VAT22", "NONE"), 4229.51); // 4 229,5081… (до 0.15.5 — 4 229,50)
  assert.equal(m(132000, 104000), 17213.11); // 17 213,1147…
});

test("«налог исключён» по-прежнему до копеек, маржа — не из округлённых чисел", () => {
  const r = orderMoney({ clientRate: 80000, carrierRate: 67000 });
  assert.equal(r?.clientNet, 65573.77);
  assert.equal(r?.carrierNet, 54918.03);
  assert.equal(r?.profit, 10655.74);
  assert.equal(r?.margin, 7991.8);
  assert.equal(r?.overhead, 2663.94);
});

test("половина копейки — от нуля, убыток — вся прибыль, нет ставки — нет маржи", () => {
  assert.equal(m(0.02, 0, "NONE", "NONE"), 0.02); // 0,015 → 0,02
  assert.equal(m(0.06, 0, "NONE", "NONE"), 0.05); // 0,045 → 0,05
  assert.equal(m(100000, 100000), 0);
  assert.equal(m(100000, 120000), -16393.44); // −16 393,4426…
  assert.equal(orderMargin({ clientRate: 1000, carrierRate: null }), null);
});

test("совпадает с точным расчётом на случайных суммах и всех ставках", () => {
  const rates: Record<VatRate, number> = { VAT22: 22, NONE: 0, VAT10: 10, VAT7: 7, VAT5: 5, VAT0: 0 };
  const vats = Object.keys(rates) as VatRate[];
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647);
  for (let i = 0; i < 20000; i++) {
    const c = rnd() % 100_000_000, k = rnd() % 100_000_000; // копейки, до 1 млн ₽
    const v1 = vats[i % 6], v2 = vats[Math.floor(i / 6) % 6];
    // Точно в рациональных числах: прибыль·(100+p₁)(100+p₂)·100 в копейках.
    const p1 = 100n + BigInt(rates[v1]), p2 = 100n + BigInt(rates[v2]);
    const num = 100n * (BigInt(c) * p2 - BigInt(k) * p1);
    const den = p1 * p2;
    const [n, d] = num > 0n ? [num * 75n, den * 100n] : [num, den];
    const abs = n < 0n ? -n : n;
    const want = Number((n < 0n ? -1n : 1n) * ((2n * abs + d) / (2n * d))) / 100;
    assert.equal(m(c / 100, k / 100, v1, v2), want, `${c} ${k} ${v1} ${v2}`);
  }
});

// 20 заявок рабочего реестра (авг.–дек. 2026; только суммы и способ оплаты).
// Маржа строк совпадает с реестром; итоги месяцев — как `=SUM(P2:P28)` листов.
const NN = "VAT22", NO = "NONE";
const REGISTER: Record<string, [VatRate, number, number][]> = {
  "2026-08": [[NO, 86000, 64000]],
  "2026-09": [[NO, 110000, 73000], [NN, 250000, 210000], [NN, 230000, 200000], [NN, 100000, 90000], [NN, 230000, 200000], [NN, 80000, 70000], [NN, 80000, 67000]],
  "2026-10": [[NN, 80000, 67000], [NO, 270000, 190000], [NO, 270000, 190000], [NO, 270000, 190000], [NO, 12000, 6000], [NN, 230000, 200000]],
  "2026-11": [[NN, 45000, 40000], [NN, 149000, 130000], [NO, 185000, 139000], [NN, 170000, 140000]],
  "2026-12": [[NN, 16000, 7000], [NO, 63000, 46000]],
};
const registerOrders = (): OrderForTotals[] =>
  Object.entries(REGISTER).flatMap(([month, rows]) =>
    rows.map(([carrierVat, c, k], i) => ({
      clientRate: c,
      carrierRate: k,
      clientVat: "VAT22" as VatRate,
      carrierVat,
      // 14:00 по Челябинску, разные дни месяца
      createdAt: `${month}-${String(i + 2).padStart(2, "0")}T09:00:00.000Z`,
    })),
  );

test("реестр: строки как в реестре, итоги месяцев и общий итог «по месяцам» = 251 704,93", () => {
  const orders = registerOrders();
  assert.equal(orders.length, 20);
  const rows = orders.map(orderMargin);
  assert.deepEqual(rows.slice(-2), [5532.79, 4229.51]);
  assert.equal(rows.reduce<number>((sum, m) => sum + Math.round((m ?? 0) * 100), 0) / 100, 251704.91); // сумма строк
  const byMonth = exactMarginsByMonth(orders);
  assert.deepEqual(
    Object.fromEntries(Object.entries(byMonth).map(([k, f]) => [k, fracToRub(f)])),
    { "2026-08": 4868.85, "2026-09": 94635.25, "2026-10": 99762.3, "2026-11": 42676.23, "2026-12": 9762.3 },
  );
  assert.equal(totalMargin(orders), 251704.93); // как в реестре
  // Для сравнения: одна СУММ на все 20 заявок (как будто один месяц) дала бы ,92.
  const oneMonth = exactMarginsByMonth(orders.map((o) => ({ ...o, createdAt: "2026-09-15T12:00:00+05:00" })));
  assert.equal(monthlyMarginTotal(oneMonth), 251704.92);
  assert.equal(computeTotals(orders as unknown as OrderDTO[]).margin, 251704.93);
});

test("месяц — по дате заявки по времени Челябинска; заявки без ставок не входят", () => {
  assert.equal(monthKeyOf("2026-11-30T19:30:00.000Z"), "2026-12"); // 00:30 по Челябинску 1 декабря
  assert.equal(monthKeyOf("2026-11-30T18:59:00.000Z"), "2026-11"); // 23:59 30 ноября
  const o: OrderForTotals = { clientRate: 130000, carrierRate: 100000, carrierVat: "NONE", createdAt: "2026-12-05T09:00:00Z" };
  assert.equal(totalMargin([o, o, o, o]), 19672.13); // один месяц: 4 × 4 918,0328 → 19 672,13
  // Те же 4 заявки в 4 разных месяцах: каждый месяц 4 918,03 → 19 672,12.
  const spread = ["2026-09", "2026-10", "2026-11", "2026-12"].map((m) => ({ ...o, createdAt: `${m}-05T09:00:00Z` }));
  assert.equal(totalMargin(spread), 19672.12);
  assert.equal(totalMargin([o, { clientRate: 5000, carrierRate: null, createdAt: o.createdAt }]), 4918.03);
  assert.equal(totalMargin([]), 0);
});

test("помесячные суммы клиентов складываются без потерь («Клиенты»)", () => {
  const orders = registerOrders();
  // Разбиваем 20 заявок на «клиентов» по 3 заявки, передаём строками и собираем обратно.
  const clients: Record<string, string>[] = [];
  for (let i = 0; i < orders.length; i += 3) clients.push(monthlyToStrings(exactMarginsByMonth(orders.slice(i, i + 3))));
  const merged = mergeMonthlyMargins(clients.map(monthlyFromStrings));
  assert.equal(monthlyMarginTotal(merged), 251704.93);
  assert.deepEqual(monthlyFromStrings({ "2026-12": "1/0", bad: "1/2" }), {});
  assert.equal(fracFromString("abc"), null);
  const a = exactOrderMargin({ clientRate: 0.3, carrierRate: 0.1 })!;
  assert.equal(fracToRub(fracFromString(fracToString(a))!), 0.12);
});
