// Общая часть автотеста (0.19.9): проверки окружения, подключение к БД, id
// серверных действий из сборки, помощники (check, action, login, page …).
// Части теста — tests/e2e/smoke/*.mjs, запуск — tests/e2e/smoke.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const DATABASE_URL = process.env.DATABASE_URL;
export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.next/server/app');

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) {
  console.error('Отказ: E2E разрешён только для localhost — тест меняет данные.');
  process.exit(2);
}
if (!DATABASE_URL) {
  console.error('Укажите DATABASE_URL тестовой базы.');
  process.exit(2);
}
if (!fs.existsSync(APP)) {
  console.error('Нет сборки .next — выполните npm run build.');
  process.exit(2);
}
// Версия из package.json — проверка «Версия X» в меню не требует правки теста при каждом выпуске.
export const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve(APP, '../../../package.json'), 'utf8')).version;
export const db = new pg.Client({ connectionString: DATABASE_URL.split('?')[0] });
await db.connect();

// --- карта имя действия -> id ---
// Next 15: имена действий есть в server-reference-manifest.json.
const ACTIONS = {};
const MANIFEST = path.resolve(APP, '../server-reference-manifest.json');
if (fs.existsSync(MANIFEST)) {
  for (const [id, a] of Object.entries(JSON.parse(fs.readFileSync(MANIFEST, 'utf8')).node ?? {})) {
    if (a.exportedName) ACTIONS[a.exportedName] = id;
  }
}
// Next 14: id ищем в собранных страницах.
if (!Object.keys(ACTIONS).length) for (const f of ['login/page.js', '(dashboard)/leads/page.js', '(dashboard)/users/page.js', '(dashboard)/profile/page.js', '(dashboard)/orders/page.js', '(dashboard)/leads/[id]/page.js']) {
  const src = fs.readFileSync(`${APP}/${f}`, 'utf8');
  for (const m of src.matchAll(/"?([0-9a-f]{40})"?:\(\)=>Promise\.resolve\(\)\.then\([\w$]+\.bind\([\w$]+,\d+\)\)\.then\([\w$]+=>[\w$]+\.([\w$]+)\)/g)) {
    ACTIONS[m[2]] = m[1];
  }
}
const need = ['login', 'logout', 'updateProfile', 'changePassword', 'createUser', 'updateUser', 'resetUserPassword', 'setUserActive', 'deleteUser', 'createLead', 'updateLead', 'deleteLead', 'reorderLeads', 'addComment', 'loadMoreFeed', 'setLeadStage', 'createOrder', 'updateOrder', 'setOrderStatus', 'setOrderNumber', 'deleteOrder',
  'setLeadPriority', 'deleteFeedItem', 'createStage', 'renameStage', 'setStageColor', 'reorderStages', 'deleteStage',
  'toggleLeadTag', 'createLeadTag', 'deleteTag', 'addOrderStop', 'updateOrderStop', 'deleteOrderStop', 'setOrderCreatedAt', 'copyOrder', 'listCityOptions', 'addDadataCity',
  'checkLeadOverlap', 'listRefusalReasons', 'refuseLead', 'takeLead', 'createRefusalReason', 'updateRefusalReason', 'deleteRefusalReason', 'setManagerPlan'];
const missing = need.filter((n) => !ACTIONS[n]);
if (missing.length) console.log('⚠️  не найдены id действий:', missing.join(', '));

// Этап менеджера по названию (у каждого менеджера свои этапы).
export async function stageOf(managerId, name) {
  return (await db.query('select id, name, position from "Stage" where "ownerId"=$1 and name=$2', [managerId, name])).rows[0];
}
export const UPLOADS = process.env.E2E_UPLOAD_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');

export let passed = 0, failed = 0;
export function check(name, cond, extra = '') {
  if (cond) { passed++; console.log('  ✅', name); }
  else { failed++; console.log('  ❌', name, extra); }
}

function cookieFrom(res) {
  const set = res.headers.getSetCookie?.() ?? [];
  const s = set.find((c) => c.startsWith('session='));
  if (!s) return undefined;
  const v = s.split(';')[0];
  return v === 'session=' ? '' : v;
}

export async function action(name, args, { cookie, path = '/leads' } = {}) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Next-Action': ACTIONS[name],
      'Content-Type': 'text/plain;charset=UTF-8',
      Accept: 'text/x-component',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('1:'));
  let data;
  try { data = line ? JSON.parse(line.slice(2)) : undefined; } catch { data = line; }
  return { status: res.status, data, cookie: cookieFrom(res), redirect: res.headers.get('x-action-redirect'), raw: text };
}

// Каждый вход — со «своего» IP (X-Real-IP, как от Nginx), чтобы повторные
// прогоны теста не упирались в ограничение неудачных попыток входа.
export const randomIp = () => `10.${1 + Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;

export async function login(email, password, ip = randomIp()) {
  const fd = new FormData();
  // Поля формы: React 19 (Next 15) — «_1_имя», React 18 (Next 14) — «1_имя».
  for (const prefix of ['_1_', '1_']) {
    fd.append(prefix + 'email', email);
    fd.append(prefix + 'password', password);
  }
  fd.append('0', '["$K1"]');
  const res = await fetch(BASE + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'Next-Action': ACTIONS.login, Accept: 'text/x-component', 'X-Real-IP': ip },
    body: fd,
  });
  const text = await res.text();
  const line = text.split('\n').find((l) => l.startsWith('1:'));
  return { cookie: cookieFrom(res), redirect: res.headers.get('x-action-redirect'), data: line ? JSON.parse(line.slice(2)) : undefined };
}

export async function page(path, cookie) {
  const res = await fetch(BASE + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  return { status: res.status, location: res.headers.get('location'), html: res.status === 200 ? await res.text() : '' };
}

// Маржа «по месяцам» (0.16.0) из БД: в каждом месяце (по дате заявки, время CRM — Челябинск)
// точная сумма маржей, округлённая до копеек; итог — сумма месяцев.
const VAT_PCT = { VAT22: 22n, NONE: 0n, VAT10: 10n, VAT7: 7n, VAT5: 5n, VAT0: 0n };
export const crmMonth = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' }).slice(0, 7);
export async function marginByMonthFromDb(whereSql, params) {
  const rows = (await db.query(`select o."clientRate"::text c, o."carrierRate"::text k, o."clientVat"::text cv, o."carrierVat"::text kv, o."createdAt" t
    from "Order" o join "Lead" l on l.id=o."leadId" where ${whereSql} and o."clientRate" is not null and o."carrierRate" is not null`, params)).rows;
  const acc = new Map(); // месяц → [N, D]
  for (const x of rows) {
    const c = BigInt(Math.round(Number(x.c) * 100)), k = BigInt(Math.round(Number(x.k) * 100));
    const p1 = 100n + VAT_PCT[x.cv], p2 = 100n + VAT_PCT[x.kv];
    let n = 100n * (c * p2 - k * p1), d = p1 * p2;
    if (n > 0n) { n *= 75n; d *= 100n; }
    const m = crmMonth(x.t);
    const [N, D] = acc.get(m) ?? [0n, 1n];
    acc.set(m, [N * d + n * D, D * d]);
  }
  const byMonth = new Map();
  let total = 0n;
  for (const [m, [N, D]] of acc) {
    const a = N < 0n ? -N : N;
    const kop = (N < 0n ? -1n : 1n) * ((2n * a + D) / (2n * D));
    byMonth.set(m, kop);
    total += kop;
  }
  return { byMonth, total };
}
/** Копейки → текст как formatMoney («251\u00a0704,93», целые — без «,00»). */
export const kopText = (kop) => (Number(kop) / 100).toLocaleString('ru-RU', { minimumFractionDigits: BigInt(kop) % 100n === 0n ? 0 : 2, maximumFractionDigits: 2 }).replace(/\s/g, '\u00a0');

/** Плитка клиента в «Клиентах» (0.16.1): от data-client-tile до следующей плитки. */
export function tileOf(html, id) {
  const i = html.indexOf(`data-client-tile="${id}"`);
  if (i < 0) return '';
  const j = html.indexOf('data-client-tile="', i + 20);
  return html.slice(i, j < 0 ? html.indexOf('</main>', i) : j);
}

export async function userId(email) {
  return (await db.query('select id from "User" where email=$1', [email])).rows[0]?.id;
}

/** Корень репозитория (части теста читают исходники: src/, prisma/, Dockerfile). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
