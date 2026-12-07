// Маржа заявки как в рабочем реестре (0.15.7). Запуск: npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { orderMargin, orderMoney } from "../../src/lib/order-money";
import type { VatRate } from "../../src/lib/types";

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
