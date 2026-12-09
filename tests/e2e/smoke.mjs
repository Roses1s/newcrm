// E2E-проверка CRM поверх HTTP: реальный Next.js (`next start`) + реальный PostgreSQL.
//
// ⚠️ ТОЛЬКО для локальной/тестовой базы со свежим сидом (npm run db:seed):
// тест меняет пароли и имена, создаёт и отключает пользователей.
//
// Запуск (из корня репозитория, после `npm run build` и `npm run start`):
//   cd tests/e2e && npm install
//   E2E_BASE_URL=http://127.0.0.1:3000 DATABASE_URL=postgresql://... node smoke.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import pg from 'pg';

const BASE = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const DATABASE_URL = process.env.DATABASE_URL;
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.next/server/app');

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
const PKG_VERSION = JSON.parse(fs.readFileSync(path.resolve(APP, '../../../package.json'), 'utf8')).version;
const db = new pg.Client({ connectionString: DATABASE_URL.split('?')[0] });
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
async function stageOf(managerId, name) {
  return (await db.query('select id, name, position from "Stage" where "ownerId"=$1 and name=$2', [managerId, name])).rows[0];
}
const UPLOADS = process.env.E2E_UPLOAD_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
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

async function action(name, args, { cookie, path = '/leads' } = {}) {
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
const randomIp = () => `10.${1 + Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;

async function login(email, password, ip = randomIp()) {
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

async function page(path, cookie) {
  const res = await fetch(BASE + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  return { status: res.status, location: res.headers.get('location'), html: res.status === 200 ? await res.text() : '' };
}

// Маржа «по месяцам» (0.16.0) из БД: в каждом месяце (по дате заявки, МСК)
// точная сумма маржей, округлённая до копеек; итог — сумма месяцев.
const VAT_PCT = { VAT22: 22n, NONE: 0n, VAT10: 10n, VAT7: 7n, VAT5: 5n, VAT0: 0n };
const mskMonth = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }).slice(0, 7);
async function marginByMonthFromDb(whereSql, params) {
  const rows = (await db.query(`select o."clientRate"::text c, o."carrierRate"::text k, o."clientVat"::text cv, o."carrierVat"::text kv, o."createdAt" t
    from "Order" o join "Lead" l on l.id=o."leadId" where ${whereSql} and o."clientRate" is not null and o."carrierRate" is not null`, params)).rows;
  const acc = new Map(); // месяц → [N, D]
  for (const x of rows) {
    const c = BigInt(Math.round(Number(x.c) * 100)), k = BigInt(Math.round(Number(x.k) * 100));
    const p1 = 100n + VAT_PCT[x.cv], p2 = 100n + VAT_PCT[x.kv];
    let n = 100n * (c * p2 - k * p1), d = p1 * p2;
    if (n > 0n) { n *= 75n; d *= 100n; }
    const m = mskMonth(x.t);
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
const kopText = (kop) => (Number(kop) / 100).toLocaleString('ru-RU', { minimumFractionDigits: BigInt(kop) % 100n === 0n ? 0 : 2, maximumFractionDigits: 2 }).replace(/\s/g, '\u00a0');

/** Плитка клиента в «Клиентах» (0.16.1): от data-client-tile до следующей плитки. */
function tileOf(html, id) {
  const i = html.indexOf(`data-client-tile="${id}"`);
  if (i < 0) return '';
  const j = html.indexOf('data-client-tile="', i + 20);
  return html.slice(i, j < 0 ? html.indexOf('</main>', i) : j);
}

async function userId(email) {
  return (await db.query('select id from "User" where email=$1', [email])).rows[0]?.id;
}

// ===========================================================================
console.log('\n▶ Вход и сессии');
const bad = await login('admin@detroid.ru', 'wrong-password');
check('неверный пароль — ошибка', bad.data?.error === 'Неверный email или пароль', JSON.stringify(bad.data));
const adm = await login('admin@detroid.ru', 'admin123');
check('вход админа — cookie + редирект на /leads', !!adm.cookie && adm.redirect?.includes('/leads'), JSON.stringify(adm));
let ADMIN = adm.cookie;
let p = await page('/leads', ADMIN);
check('/leads открывается', p.status === 200 && p.html.includes('Лиды'), p.status);
check('страница входа без демо-паролей', !(await page('/login')).html.includes('admin123'));

const loCookie = (await login('admin@detroid.ru', 'admin123')).cookie;
const lo = await page('/api/auth/logout', loCookie);
check('/api/auth/logout → 303 на /login', lo.status === 303 && lo.location === '/login', `${lo.status} ${lo.location}`);
p = await page('/leads', loCookie);
check('/api/auth/logout отзывает сессию', p.status === 307 && (p.location ?? '').includes('/api/auth/logout'), `${p.status} ${p.location}`);
p = await page('/leads', ADMIN);
check('другая сессия после /api/auth/logout жива', p.status === 200, p.status);

console.log('\n▶ Профиль');
let r = await action('updateProfile', [{ name: 'А' }], { cookie: ADMIN, path: '/profile' });
check('слишком короткое имя — ошибка', r.data?.ok === false, JSON.stringify(r.data));
r = await action('updateProfile', [{ name: 'Админ Тестов' }], { cookie: ADMIN, path: '/profile' });
check('смена имени', r.data?.ok === true, JSON.stringify(r.data));
p = await page('/profile', ADMIN);
check('/profile показывает новое имя', p.status === 200 && p.html.includes('Админ Тестов'), p.status);

r = await action('changePassword', [{ currentPassword: 'nope', newPassword: 'NewAdminPass1' }], { cookie: ADMIN, path: '/profile' });
check('неверный текущий пароль — ошибка', r.data?.error === 'Текущий пароль указан неверно', JSON.stringify(r.data));
r = await action('changePassword', [{ currentPassword: 'admin123', newPassword: 'short' }], { cookie: ADMIN, path: '/profile' });
check('короткий новый пароль — ошибка', r.data?.ok === false, JSON.stringify(r.data));

const adminSecondDevice = (await login('admin@detroid.ru', 'admin123')).cookie;
r = await action('changePassword', [{ currentPassword: 'admin123', newPassword: 'NewAdminPass1' }], { cookie: ADMIN, path: '/profile' });
check('смена пароля — ok + новая cookie', r.data?.ok === true && !!r.cookie, JSON.stringify(r.data));
const OLD_ADMIN = ADMIN;
ADMIN = r.cookie;
p = await page('/leads', ADMIN);
check('текущая сессия продолжает работать', p.status === 200, p.status);
p = await page('/leads', adminSecondDevice);
check('сессия на «другом устройстве» завершена', p.status === 307 && p.location?.includes('/api/auth/logout'), `${p.status} ${p.location}`);
p = await page('/leads', OLD_ADMIN);
check('старая cookie этого браузера недействительна', p.status === 307, `${p.status} ${p.location}`);
check('вход со старым паролем невозможен', (await login('admin@detroid.ru', 'admin123')).data?.ok === undefined && !(await login('admin@detroid.ru', 'admin123')).cookie);
check('вход с новым паролем', !!(await login('admin@detroid.ru', 'NewAdminPass1')).cookie);

console.log('\n▶ Пользователи (админ)');
p = await page('/users', ADMIN);
check('/users открывается у админа', p.status === 200 && p.html.includes('Пользователи'), p.status);
const MGR2 = (await login('manager2@detroid.ru', 'manager123')).cookie;
p = await page('/users', MGR2);
check('/users для менеджера → редирект на /leads', p.status === 307 && p.location?.includes('/leads'), `${p.status} ${p.location}`);

r = await action('createUser', [{ name: 'Пётр Новиков', email: 'Manager3@Detroid.ru ', password: 'Manager3Pass', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('создание пользователя (email нормализуется)', r.data?.ok === true && r.data.user.email === 'manager3@detroid.ru', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Дубль', email: 'manager3@detroid.ru', password: 'Manager3Pass', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('дубль email — ошибка', r.data?.error === 'Пользователь с таким email уже существует', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Плохой', email: 'not-an-email', password: 'Manager3Pass', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('некорректный email — ошибка', r.data?.error === 'Некорректный email', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Хакер', email: 'h@detroid.ru', password: 'Manager3Pass', role: 'ADMIN' }], { cookie: MGR2, path: '/users' });
check('менеджер не может создавать пользователей', r.data?.error === 'Доступно только администратору', JSON.stringify(r.data));

let MGR3 = (await login('manager3@detroid.ru', 'Manager3Pass')).cookie;
check('новый менеджер может войти', !!MGR3);

const adminId = await userId('admin@detroid.ru');
const m1 = await userId('manager1@detroid.ru');
const m2 = await userId('manager2@detroid.ru');
const m3 = await userId('manager3@detroid.ru');

r = await action('updateUser', [{ id: adminId, name: 'Админ Тестов', email: 'admin@detroid.ru', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('нельзя сменить собственную роль', r.data?.error === 'Нельзя изменить собственную роль', JSON.stringify(r.data));
r = await action('updateUser', [{ id: m1, name: 'Ирина Соколова', email: 'manager1@detroid.ru', role: 'ADMIN' }], { cookie: ADMIN, path: '/users' });
check('нельзя сделать админом менеджера с лидами', r.data?.ok === false && String(r.data.error).includes('лид'), JSON.stringify(r.data));
r = await action('updateUser', [{ id: m3, name: 'Пётр Новиков-Старший', email: 'manager2@detroid.ru', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('нельзя занять чужой email', r.data?.error === 'Пользователь с таким email уже существует', JSON.stringify(r.data));
r = await action('updateUser', [{ id: m3, name: 'Пётр Новиков-Старший', email: 'petr@detroid.ru', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
check('редактирование имени и email', r.data?.ok === true && r.data.user.email === 'petr@detroid.ru', JSON.stringify(r.data));

r = await action('resetUserPassword', [{ id: adminId, password: 'Whatever123' }], { cookie: ADMIN, path: '/users' });
check('админ не сбрасывает свой пароль здесь', r.data?.ok === false, JSON.stringify(r.data));
r = await action('resetUserPassword', [{ id: m3, password: 'PetrNewPass1' }], { cookie: ADMIN, path: '/users' });
check('новый пароль сотруднику', r.data?.ok === true, JSON.stringify(r.data));
p = await page('/leads', MGR3);
check('сессия сотрудника завершена после сброса', p.status === 307, `${p.status} ${p.location}`);
MGR3 = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
check('вход с новым паролем и email', !!MGR3);


console.log('\n▶ Заявки и клиенты');
{
  const MGR1o = (await login('manager1@detroid.ru', 'manager123')).cookie;
  const MGR2o = (await login('manager2@detroid.ru', 'manager123')).cookie;
  // Лид manager1 без заявок и клиент manager2 (есть заявка в сиде).
  const greb = (await db.query(
    `select id, company, "assignedManagerId" from "Lead" l where "assignedManagerId"=$1
     and not exists (select 1 from "Order" o where o."leadId"=l.id) order by company limit 1`, [m1])).rows[0];
  const stroy = (await db.query(
    `select id, company from "Lead" where company='ООО «СтройГрупп»' and "assignedManagerId"=$1`, [m2])).rows[0];
  check('тестовые лиды найдены', !!greb && !!stroy, JSON.stringify({ greb, stroy }));
  const GREB = greb.company;

  // «Клиенты» — вся база CRM: и лиды без заявок, и чужие клиенты (без деталей).
  {
    const leadsOf = async (id) => (await db.query(
      'select id, company, phone, "contactName" from "Lead" where "assignedManagerId"=$1', [id])).rows;
    const own = await leadsOf(m1);
    const foreign = await leadsOf(m2);
    const pc = await page('/clients', MGR1o);
    check('«Клиенты»: лид без заявок тоже в списке', pc.status === 200 && pc.html.includes(GREB), pc.status);
    check('«Клиенты»: видны все клиенты CRM, включая чужих',
      [...own, ...foreign].every((l) => pc.html.includes(l.company)));
    check('«Клиенты»: свои контакты видны', own.every((l) => pc.html.includes(l.phone)));
    const noPhone = foreign.filter((l) => !pc.html.includes(l.phone));
    check('«Клиенты»: телефоны чужих клиентов видны (0.16.3)', noPhone.length === 0,
      noPhone.map((l) => l.company).join(', '));
    const fWithContact = foreign.filter((l) => l.contactName);
    check('«Клиенты»: контактное лицо чужого клиента видно (0.16.2)', fWithContact.length > 0 && fWithContact.every((l) => pc.html.includes(l.contactName)),
      fWithContact.length);
    const pf = await page('/leads/' + foreign[0].id, MGR1o);
    check('чужую карточку клиента открыть нельзя',
      pf.html.includes('Нет доступа к карточке клиента') && !pf.html.includes(foreign[0].phone) && !pf.html.includes('Заявки клиента'),
      pf.status);
    const pa = await page('/leads/' + foreign[0].id, ADMIN);
    check('админ открывает любую карточку', pa.status === 200 && pa.html.includes('Заявки клиента') && pa.html.includes(foreign[0].phone));
    const p404 = await page('/leads/nope-not-exists', MGR1o);
    check('несуществующий клиент — 404', p404.status === 404, p404.status);
  }

  let p1 = await page('/orders', MGR1o);
  check('/orders у менеджера — только свои заявки',
    p1.status === 200 && p1.html.includes('ТрансЛогистик') && !p1.html.includes('СтройГрупп'), p1.status);
  p1 = await page('/orders', ADMIN);
  check('/orders у админа — все заявки', p1.html.includes('ТрансЛогистик') && p1.html.includes('СтройГрупп'));
  p1 = await page('/orders?manager=' + m2, ADMIN);
  check('/orders: фильтр админа по менеджеру', p1.html.includes('СтройГрупп') && !p1.html.includes('ТрансЛогистик'));

  const input = {
    status: 'NEW',
    loadingStops: [{ city: 'Москва', street: 'Складская 1', contact: null }],
    unloadingStops: [{ city: 'Тула', street: 'Заводская 2', contact: 'Пётр, +7 900 555-66-77' }],
    loadingDate: '2026-12-10', unloadingDate: '2026-12-11', cargo: 'Палеты', weightTons: 10,
    volumeM3: null, vehicleType: 'Тент', clientRate: 80000, carrierRate: 65000,
    carrierName: 'ИП Петров', driverName: 'Сергей', driverPhone: '+7 900 111-22-33',
    vehiclePlate: 'А001АА 77', comment: 'Тест',
  };
  let o = await action('createOrder', [greb.id, { ...input, loadingStops: [{ city: '  ', street: 'Складская 1' }] }], { cookie: MGR1o, path: '/orders' });
  check('без города загрузки — ошибка (0.15.0)', o.data?.error === 'Укажите город загрузки', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, unloadingStops: [] }], { cookie: MGR1o, path: '/orders' });
  check('без точки выгрузки — ошибка (0.15.0)', o.data?.error === 'Укажите город выгрузки', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, loadingStops: Array.from({ length: 11 }, () => ({ city: 'Москва' })) }], { cookie: MGR1o, path: '/orders' });
  check('больше 10 точек — ошибка (0.15.0)', o.data?.error === 'Не больше 10 точек', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, loadingStops: [{ city: 'Москва', hack: 1 }] }], { cookie: MGR1o, path: '/orders' });
  check('неизвестное поле точки — ошибка (0.15.0)', o.data?.error === 'Некорректное поле точки маршрута', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, unloadingDate: '2026-12-01' }], { cookie: MGR1o, path: '/orders' });
  check('выгрузка раньше загрузки — ошибка', o.data?.error === 'Дата выгрузки не может быть раньше даты загрузки', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, loadingDate: '2026-02-30' }], { cookie: MGR1o, path: '/orders' });
  check('несуществующая дата — ошибка', o.data?.ok === false && String(o.data.error).includes('дата'), JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, weightTons: -5 }], { cookie: MGR1o, path: '/orders' });
  check('отрицательный вес — ошибка', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, status: 'HACK' }], { cookie: MGR1o, path: '/orders' });
  check('неизвестный статус — ошибка', o.data?.error === 'Некорректный статус', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, input], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не создаёт заявку по лиду', o.data?.error === 'Нет доступа к этому лиду', JSON.stringify(o.data));

  o = await action('createOrder', [greb.id, input], { cookie: MGR1o, path: '/orders' });
  const created = o.data?.order;
  check('заявка из лида создана', o.data?.ok === true && created?.client.id === greb.id && created.manager.id === m1, JSON.stringify(o.data));
  check('номер — следующий по порядку (№5)', created?.number === 5, created?.number);
  check('дата сохраняется без сдвига', created?.loadingDate === '2026-12-10' && created?.unloadingDate === '2026-12-11',
    `${created?.loadingDate} ${created?.unloadingDate}`);
  check('автор заявки', created?.createdBy.id === m1);

  o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван' }], { cookie: MGR1o, path: '/orders' });
  check('редактирование заявки', o.data?.ok === true && o.data.order.clientRate === 90000 && o.data.order.driverName === 'Иван' && o.data.order.cargo === 'Палеты', JSON.stringify(o.data));
  // 0.14.5: правка — только переданные поля; статус так не меняется.
  await action('setOrderStatus', [created.id, 'VERIFIED'], { cookie: MGR1o, path: '/orders' });
  o = await action('updateOrder', [created.id, { cargo: 'Трубы' }], { cookie: MGR1o, path: '/orders' });
  check('правка одного поля не трогает статус и другие поля (0.14.5)', o.data?.ok === true && o.data.order.cargo === 'Трубы' && o.data.order.status === 'VERIFIED' && o.data.order.driverName === 'Иван' && o.data.order.clientRate === 90000, JSON.stringify(o.data?.order));
  o = await action('updateOrder', [created.id, { status: 'UNLOADED' }], { cookie: MGR1o, path: '/orders' });
  let stNow = (await db.query('select status::text s from "Order" where id=$1', [created.id])).rows[0].s;
  check('статус через правку полей — ошибка, статус прежний (0.14.5)', o.data?.ok === false && o.data.error === 'Некорректное поле заявки' && stNow === 'VERIFIED', `${JSON.stringify(o.data)} ${stNow}`);
  o = await action('updateOrder', [created.id, { unloadingDate: '2026-12-01' }], { cookie: MGR1o, path: '/orders' });
  check('правка даты сверяется с сохранённой (0.14.5)', o.data?.error === 'Дата выгрузки не может быть раньше даты загрузки', JSON.stringify(o.data));
  o = await action('updateOrder', [created.id, { loadingCity: 'Тверь' }], { cookie: MGR1o, path: '/orders' });
  check('старые поля города/адреса в правке — ошибка (0.15.0)', o.data?.error === 'Некорректное поле заявки', JSON.stringify(o.data));
  o = await action('updateOrder', [created.id, { cargo: 'Палеты' }], { cookie: MGR1o, path: '/orders' });
  // Деньги: DECIMAL(12,2), копейки округляются, маржа без ошибок float.
  o = await action('updateOrder', [created.id, { clientRate: 1234.567, carrierRate: 0.1 }], { cookie: MGR1o, path: '/orders' });
  check('ставка округляется до копеек', o.data?.ok === true && o.data.order.clientRate === 1234.57 && o.data.order.carrierRate === 0.1, JSON.stringify(o.data?.order?.clientRate));
  let dbRates = (await db.query('select "clientRate"::text c, "carrierRate"::text k, pg_typeof("clientRate")::text t from "Order" where id=$1', [created.id])).rows[0];
  check('ставки в БД — numeric с копейками', dbRates.t === 'numeric' && dbRates.c === '1234.57' && dbRates.k === '0.10', JSON.stringify(dbRates));
  o = await action('updateOrder', [created.id, { clientRate: 0.3, carrierRate: 0.1 }], { cookie: MGR1o, path: '/orders' });
  p1 = await page('/orders', MGR1o);
  // 0,30 и 0,10 с НДС 22%: точно 0,20 / 1,22 = 0,1639… × 75 % = 0,1229… → 0,12
  // (как в реестре, 0.15.7; раньше из округлённых 0,25 − 0,08 выходило 0,13).
  check('маржа 0,30 / 0,10 → 0,12 (НДС и издержки, без ошибок округления)', o.data?.ok === true && /data-order-row-margin[^>]*>0,12 ₽/.test(p1.html) && !p1.html.includes('0,1299'), JSON.stringify(o.data?.order?.clientRate));
  o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван' }], { cookie: MGR1o, path: '/orders' });
  o = await action('updateOrder', [created.id, { cargo: 'Чужая правка' }], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не редактирует', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'LOADED'], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не меняет статус', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'LOADED'], { cookie: MGR1o, path: '/orders' });
  check('смена статуса', o.data?.ok === true && o.data.order.status === 'LOADED', JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'LOADED'], { cookie: ADMIN, path: '/orders' });
  check('админ меняет статус любой заявки', o.data?.ok === true, JSON.stringify(o.data));

  console.log('\n▶ Статусы и страница заявки (0.13)');
  {
    const labels = (await db.query(`select e.enumlabel l from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='OrderStatus' order by e.enumsortorder`)).rows.map((x) => x.l);
    check('в БД ровно 4 статуса заявки', labels.join() === 'NEW,VERIFIED,LOADED,UNLOADED', labels.join());
    for (const old of ['PAID', 'CANCELLED', 'SEARCHING']) {
      o = await action('setOrderStatus', [created.id, old], { cookie: MGR1o, path: '/orders' });
      check(`старый статус ${old} — ошибка`, o.data?.ok === false && o.data.error === 'Некорректный статус', JSON.stringify(o.data));
    }
    const num = created.number;
    let op = await page('/orders', MGR1o);
    check('в списке заявок — ссылка на страницу заявки', op.html.includes(`href="/orders/${num}"`) && !op.html.includes('Отменена') && !op.html.includes('Оплачена'));
    op = await page('/orders?open=' + created.id, MGR1o);
    check('старая ссылка ?open= ведёт на страницу заявки', op.status === 307 && op.location?.endsWith(`/orders/${num}`), `${op.status} ${op.location}`);
    op = await page(`/orders/${num}`, MGR1o);
    const strip = op.html.slice(op.html.indexOf('data-order-status-strip'), op.html.indexOf('</div>', op.html.indexOf('data-order-status-strip')));
    check('страница заявки открывается: шапка, статусы, поля, чаттер', op.status === 200 && op.html.includes('data-order-page') && op.html.includes(`№<!-- -->${num}`)
      && ['Новая', 'Проверена и подписана заявка', 'Машина загрузилась', 'Машина выгрузилась'].every((x) => strip.includes(x))
      && /aria-pressed="true"[^>]*data-status="LOADED"/.test(strip)
      && ['Маршрут', 'Груз и транспорт', 'Исполнитель', 'Позиции заказа'].every((x) => op.html.includes(`data-order-section="${x}"`)) && !op.html.includes('data-order-section="Финансы"')
      && /data-pill-field="UNLOADING-city"[\s\S]{0,600}Тула/.test(op.html) && /lead-chatter["\s]/.test(op.html), op.status);
    check('смена статуса записана в историю заявки', Number((await db.query(`select count(*) from "LeadEvent" where "orderId"=$1 and changes::text like '%Статус заявки №%'`, [created.id])).rows[0].count) > 0);
    check('чаттер заявки: смена статуса есть, «Заявка создана» нет (0.15.2)', !op.html.includes('Заявка создана') && op.html.includes('Машина загрузилась'));
    check('при создании заявки записи «создана» не пишутся (0.15.2)', Number((await db.query(`select count(*) from "LeadEvent" where "leadId"=$1 and (text like 'Создана заявка №%' or text like 'Заявка создана%')`, [greb.id])).rows[0].count) === 0);
    {
      // Старые записи (до 0.15.2) скрыты и в чаттере заявки, и в чаттере лида.
      await db.query(`insert into "LeadEvent" (id, "leadId", "orderId", "authorId", text, "createdAt") values
        ('legacy-created-lead', $1, null, $3, 'Создана заявка №' || $4 || ': Москва → Тула', now()),
        ('legacy-created-order', $1, $2, $3, 'Заявка создана: Москва → Тула', now())`, [greb.id, created.id, m1, num]);
      const po = await page(`/orders/${num}`, MGR1o);
      const pl0 = await page('/leads/' + greb.id, MGR1o);
      check('старые «Заявка создана» / «Создана заявка №N» скрыты в обоих чаттерах',
        !po.html.includes('legacy-created') && !po.html.includes('Заявка создана') && !pl0.html.includes('legacy-created') && !pl0.html.includes(`Создана заявка №${num}`) && pl0.html.includes('data-feed-id='));
      const mo = await action('loadMoreFeed', [greb.id, { createdAt: new Date(Date.now() + 60000).toISOString(), id: 'zzzz' }], { cookie: MGR1o, path: '/leads/' + greb.id });
      check('и при подгрузке ленты лида', mo.data?.ok === true && !mo.data.items.some((x) => String(x.id).startsWith('legacy-created')), JSON.stringify(mo.data?.items?.length));
    }
    // Позиции заказа (0.13.1): цена, налог, «налог исключён», маржа; комментарий — во вкладке «Прочая информация».
    o = await action('updateOrder', [created.id, { clientRate: 132000, carrierRate: 104000 }], { cookie: MGR1o, path: `/orders/${num}` });
    check('новая заявка — НДС 22% у обеих сторон', o.data?.order?.clientVat === 'VAT22' && o.data.order.carrierVat === 'VAT22', JSON.stringify(o.data?.order));
    op = await page(`/orders/${num}`, MGR1o);
    const items = op.html.slice(op.html.indexOf('data-order-items'), op.html.indexOf('data-order-other'));
    check('позиции заказа: продукт, цены, «налог исключён», маржа + 17 213,11 ₽ (как в реестре, 0.15.7)',
      items.includes('Транспортно-экспедиционное обслуживание') && items.includes('Заказчик') && items.includes('Перевозчик')
      && /value="132000"/.test(items) && /value="104000"/.test(items)
      && /data-order-net="client"[^>]*>108\u00a0197 ₽/.test(items) && /data-order-net="carrier"[^>]*>85\u00a0246 ₽/.test(items)
      && /data-order-margin[^>]*>\+ 17\u00a0213,11 ₽/.test(items) && [...items.matchAll(/>(НДС \d+%|Без НДС)<\/option>/g)].map((m) => m[1]).slice(0, 6).join() === 'НДС 22%,Без НДС,НДС 10%,НДС 7%,НДС 5%,НДС 0%',
      items.slice(0, 300));
    check('расшифровки маржи нет (0.14.1) — только итог «Маржа»', !op.html.includes('data-order-calc') && !items.includes('Издержки компании') && !items.includes('Налоговый вычет'));
    const other = op.html.slice(op.html.indexOf('data-order-other'));
    check('«Прочая информация» — комментарий (вкладка скрыта)', /id="order-panel-other"[^>]*hidden=""/.test(op.html) && /aria-label="Комментарий"/.test(other.slice(0, other.indexOf('<script'))));
    o = await action('updateOrder', [created.id, { clientRate: 132000, carrierRate: 104000, clientVat: 'VAT5', carrierVat: 'NONE' }], { cookie: MGR1o, path: `/orders/${num}` });
    let vats = (await db.query('select "clientVat"::text c, "carrierVat"::text k from "Order" where id=$1', [created.id])).rows[0];
    check('налог меняется и хранится в БД', o.data?.ok === true && vats.c === 'VAT5' && vats.k === 'NONE', JSON.stringify(vats));
    o = await action('updateOrder', [created.id, { clientRate: 132000, carrierRate: 104000 }], { cookie: MGR1o, path: `/orders/${num}` });
    vats = (await db.query('select "clientVat"::text c, "carrierVat"::text k from "Order" where id=$1', [created.id])).rows[0];
    check('без поля налога — налог не меняется', o.data?.ok === true && vats.c === 'VAT5' && vats.k === 'NONE', JSON.stringify(vats));
    op = await page(`/orders/${num}`, MGR1o);
    check('«налог исключён» по выбранному налогу (5% и без НДС)', /data-order-net="client"[^>]*>125\u00a0714 ₽/.test(op.html) && /data-order-net="carrier"[^>]*>104\u00a0000 ₽/.test(op.html));
    o = await action('updateOrder', [created.id, { clientVat: 'VAT18' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('неизвестный налог — ошибка', o.data?.error === 'Некорректный налог («Заказчик»)', JSON.stringify(o.data));
    o = await action('updateOrder', [created.id, { clientRate: 1000, carrierRate: 1500 }], { cookie: MGR1o, path: `/orders/${num}` });
    op = await page(`/orders/${num}`, MGR1o);
    // 1000 (НДС 5%) − 1500 (без НДС) = −547,62; при убытке издержки не начисляются.
    check('отрицательная маржа — «− 547,62 ₽», без издержек', /data-order-margin[^>]*>− 547,62 ₽/.test(op.html));
    await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван' }], { cookie: MGR1o, path: `/orders/${num}` });
    op = await page(`/orders/${num}`, MGR1o);
    check('на странице заявки — ссылка на лида и «Назад: Заявки»', op.html.includes(`href="/leads/${greb.id}"`) && op.html.includes('<span class="truncate">Заявки</span>'));
    op = await page(`/orders/${num}?from=lead`, MGR1o);
    check('?from=lead — назад к лиду', op.html.includes(`<span class="truncate">${GREB}</span>`) && !op.html.includes('<span class="truncate">Заявки</span>'));
    op = await page(`/orders/${num}`, MGR2o);
    check('чужой менеджер не открывает заявку', op.html.includes('Нет доступа к заявке') && !op.html.includes('Заводская 2'));
    op = await page('/orders/999999', MGR1o);
    check('несуществующая заявка — 404', op.status === 404, op.status);
    op = await page('/orders/abc', MGR1o);
    check('некорректный номер заявки — 404', op.status === 404, op.status);
    op = await page('/leads/' + greb.id, MGR1o);
    check('из «Заявок клиента» — ссылка на страницу заявки с возвратом', op.html.includes(`href="/orders/${num}?from=lead"`));
    check('в чаттере лида нет смен статуса заявки (0.14) и «Заявка создана»',
      op.html.includes('data-feed-id=') && !op.html.includes('Статус заявки') && !op.html.includes('Заявка создана: Москва'));

    // Чаттер заявки: свои записи и файлы.
    o = await action('addComment', [greb.id, 'Заметка по заявке', [], created.id], { cookie: MGR1o, path: `/orders/${num}` });
    const noteO = o.data?.item?.id;
    check('примечание в чаттер заявки', o.data?.ok === true && (await db.query('select "orderId" from "Comment" where id=$1', [noteO])).rows[0]?.orderId === created.id, JSON.stringify(o.data));
    const otherOrder = (await db.query('select id from "Order" where "leadId"<>$1 limit 1', [greb.id])).rows[0];
    o = await action('addComment', [greb.id, 'Чужая заявка', [], otherOrder.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('заявка другого лида в чаттере — ошибка', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('addComment', [greb.id, 'Не мой лид', [], created.id], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не пишет в чаттер заявки', o.data?.ok === false, JSON.stringify(o.data));
    op = await page(`/orders/${num}`, MGR1o);
    const pl2 = await page('/leads/' + greb.id, MGR1o);
    check('примечание видно в заявке, но не в лиде', op.html.includes('Заметка по заявке') && !pl2.html.includes('Заметка по заявке'));
    const fdo = new FormData();
    fdo.append('file', new Blob(['ТТН'], { type: 'text/plain' }), 'ттн.txt');
    fdo.append('orderId', created.id);
    const upo = await (await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdo, headers: { Cookie: MGR1o } })).json();
    check('файл в чаттер заявки загружен', upo.ok === true && (await db.query('select "orderId" from "Attachment" where id=$1', [upo.attachment?.id])).rows[0]?.orderId === created.id, JSON.stringify(upo));
    const fdx = new FormData();
    fdx.append('file', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
    fdx.append('orderId', otherOrder.id);
    const upx = await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdx, headers: { Cookie: MGR1o } });
    check('файл с заявкой другого лида — 404', upx.status === 404, upx.status);
    o = await action('addComment', [greb.id, 'файл в лид', [upo.attachment.id]], { cookie: MGR1o, path: '/leads/' + greb.id });
    check('файл заявки нельзя приложить в чаттер лида', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('addComment', [greb.id, 'ТТН приложена', [upo.attachment.id], created.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('файл приложен к примечанию заявки', o.data?.ok === true && o.data.item.attachments.length === 1, JSON.stringify(o.data));
    const fileO = path.join(UPLOADS, upo.attachment.id);
    check('файл заявки на диске', fs.existsSync(fileO));
    o = await action('loadMoreFeed', [greb.id, { createdAt: new Date(Date.now() + 60000).toISOString(), id: 'zzzz' }, created.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('лента заявки листается и содержит только её записи', o.data?.ok === true && o.data.items.some((x) => x.id === noteO)
      && !o.data.items.some((x) => x.kind === 'event' && String(x.text).startsWith('Создана заявка')), JSON.stringify(o.data?.items?.length));
    o = await action('deleteFeedItem', [greb.id, 'note', noteO, created.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('удаление записи чаттера заявки', o.data?.ok === true && Number((await db.query('select count(*) from "Comment" where id=$1', [noteO])).rows[0].count) === 0, JSON.stringify(o.data));
    globalThis.__orderFile = fileO;

    console.log('\n▶ Номер, города, тип кузова, прицеп, просмотр картинок (0.14.1)');
    // Точки маршрута (0.15.0): город, улица, ответственный; несколько городов.
    let stopsDb = (await db.query(`select kind::text k, position p, city, street, contact from "OrderStop" where "orderId"=$1 order by kind, position`, [created.id])).rows;
    check('точки маршрута сохранены при создании (0.15.0)', stopsDb.length === 2 && stopsDb[0].k === 'LOADING' && stopsDb[0].city === 'Москва' && stopsDb[0].street === 'Складская 1'
      && stopsDb[1].k === 'UNLOADING' && stopsDb[1].city === 'Тула' && stopsDb[1].contact === 'Пётр, +7 900 555-66-77', JSON.stringify(stopsDb));
    const noStops = Number((await db.query(`select count(*) from "Order" o where not exists (select 1 from "OrderStop" s where s."orderId"=o.id and s.kind='LOADING') or not exists (select 1 from "OrderStop" s where s."orderId"=o.id and s.kind='UNLOADING')`)).rows[0].count);
    check('у всех заявок есть точки загрузки и выгрузки', noStops === 0, noStops);
    const colsLeft = (await db.query(`select column_name c from information_schema.columns where table_name='Order' and column_name in ('loadingAddress','unloadingAddress','loadingCity','unloadingCity')`)).rows;
    check('старых колонок адреса и города нет (0.15.0)', colsLeft.length === 0, JSON.stringify(colsLeft));
    const lStop = created.loadingStops?.[0];
    const uStop = created.unloadingStops?.[0];
    check('в заявке — точки загрузки и выгрузки', lStop?.city === 'Москва' && uStop?.street === 'Заводская 2', JSON.stringify(created.loadingStops));
    o = await action('updateOrderStop', [lStop.id, { city: ' Подольск ' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('город точки меняется', o.data?.ok === true && o.data.order.loadingStops[0].city === 'Подольск' && o.data.order.loadingStops[0].street === 'Складская 1', JSON.stringify(o.data?.order?.loadingStops));
    o = await action('updateOrderStop', [uStop.id, { city: '' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('пустой город точки — null, улица и ответственный на месте', o.data?.ok === true && o.data.order.unloadingStops[0].city === null && o.data.order.unloadingStops[0].contact === 'Пётр, +7 900 555-66-77', JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('updateOrderStop', [uStop.id, { city: 'Тула', street: 'Заводская 2, ворота 3' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('улица точки меняется', o.data?.ok === true && o.data.order.unloadingStops[0].street === 'Заводская 2, ворота 3', JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('updateOrderStop', [lStop.id, { city: 'Г'.repeat(101) }], { cookie: MGR1o, path: `/orders/${num}` });
    check('город длиннее 100 символов — ошибка', o.data?.ok === false && o.data.error === 'Поле «Город загрузки» длиннее 100 символов', JSON.stringify(o.data));
    o = await action('updateOrderStop', [lStop.id, { orderId: 'x' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('чужое поле точки — ошибка', o.data?.error === 'Некорректное поле точки маршрута', JSON.stringify(o.data));
    o = await action('updateOrderStop', [lStop.id, { contact: 'Хакер' }], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не правит точку', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
    o = await action('addOrderStop', [created.id, 'UNLOADING'], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не добавляет город', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
    o = await action('addOrderStop', [created.id, 'MIDDLE'], { cookie: MGR1o, path: `/orders/${num}` });
    check('неизвестный вид точки — ошибка', o.data?.error === 'Некорректная точка маршрута', JSON.stringify(o.data));
    o = await action('addOrderStop', [created.id, 'UNLOADING'], { cookie: MGR1o, path: `/orders/${num}` });
    const uStop2 = o.data?.order?.unloadingStops?.[1];
    check('«+ Добавить город»: вторая точка выгрузки (пустая, в конце)', o.data?.ok === true && o.data.order.unloadingStops.length === 2 && uStop2.city === null && o.data.order.unloadingStops[0].id === uStop.id, JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('updateOrderStop', [uStop2.id, { city: 'Ясногорск', street: 'ул. Ленина, 1', contact: 'Анна, +7 900 123-45-67' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('вторая точка: город, улица, ответственный', o.data?.ok === true && o.data.order.unloadingStops[1].city === 'Ясногорск' && o.data.order.unloadingStops[1].contact === 'Анна, +7 900 123-45-67', JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('deleteOrderStop', [lStop.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('последнюю точку загрузки удалить нельзя', o.data?.error === 'Должна остаться хотя бы одна точка загрузки', JSON.stringify(o.data));
    o = await action('deleteOrderStop', [uStop2.id], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не удаляет точку', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
    // Лимит — 10 точек одного вида.
    for (let k = 0; k < 9; k++) await action('addOrderStop', [created.id, 'LOADING'], { cookie: MGR1o, path: `/orders/${num}` });
    o = await action('addOrderStop', [created.id, 'LOADING'], { cookie: MGR1o, path: `/orders/${num}` });
    let lCount = Number((await db.query(`select count(*) from "OrderStop" where "orderId"=$1 and kind='LOADING'`, [created.id])).rows[0].count);
    check('больше 10 точек загрузки — ошибка', o.data?.error === 'Не больше 10 точек' && lCount === 10, `${JSON.stringify(o.data)} ${lCount}`);
    for (const x of (await db.query(`select id from "OrderStop" where "orderId"=$1 and kind='LOADING' and id<>$2`, [created.id, lStop.id])).rows) {
      await action('deleteOrderStop', [x.id], { cookie: MGR1o, path: `/orders/${num}` });
    }
    lCount = Number((await db.query(`select count(*) from "OrderStop" where "orderId"=$1 and kind='LOADING'`, [created.id])).rows[0].count);
    check('лишние точки удалены', lCount === 1, lCount);
    o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван', vehicleType: 'Рефрижератор' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('тип кузова меняется', o.data?.ok === true && o.data.order.vehicleType === 'Рефрижератор', JSON.stringify(o.data?.order));
    o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван', vehicleType: 'Рефрижератор', hasTrailer: true, trailerPlate: ' ВЕ 1234 50 ' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('прицеп: отметка и номер', o.data?.ok === true && o.data.order.hasTrailer === true && o.data.order.trailerPlate === 'ВЕ 1234 50', JSON.stringify(o.data?.order));
    op = await page(`/orders/${num}`, MGR1o);
    let html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    const route = html.slice(html.indexOf('data-order-section="Маршрут"'), html.indexOf('data-order-section="Груз и транспорт"'));
    // 0.18.0: подсказки городов — из справочника (без datalist).
    const at = (x) => route.indexOf(x);
    const routeParts = {
      pill: /data-pill-field="LOADING-city"[\s\S]{0,400}--tag:#10b981[\s\S]{0,200}Подольск/.test(route),
      street: /aria-label="Улица загрузки"[^>]*value="Складская 1"/.test(route),
      cities: route.includes('data-row="Город выгрузки 1"') && route.includes('data-row="Город выгрузки 2"') && route.includes('aria-label="Изменить: Город выгрузки 2"'),
      street1: /aria-label="Улица выгрузки 1"[^>]*value="Заводская 2, ворота 3"/.test(route),
      contact1: /aria-label="Ответственный на выгрузке 1"[^>]*value="Пётр, \+7 900 555-66-77"/.test(route),
      contact2: /aria-label="Ответственный на выгрузке 2"[^>]*value="Анна, \+7 900 123-45-67"/.test(route),
      order: at('data-row="Город выгрузки 2"') > at('data-row="Город выгрузки 1"') && at('>Ясногорск<') > at('>Тула<'),
      loadDate: at('data-row="Дата загрузки"') > at('data-row="Город загрузки"') && at('data-row="Дата загрузки"') < at('data-row="Город выгрузки 1"'),
      unloadDate: at('data-row="Дата выгрузки"') > at('data-row="Город выгрузки 2"'),
      noList: !route.includes('<datalist'),
    };
    check('маршрут: точки по порядку — город, улица, ответственный; даты после точек (0.15.0)',
      Object.values(routeParts).every(Boolean), JSON.stringify(routeParts));
    check('кнопки «+ Добавить город»; удалить можно только лишнюю точку (0.15.0)',
      route.includes('Добавить город загрузки') && route.includes('Добавить город выгрузки')
      && (route.match(/data-stop-remove/g) ?? []).length === 2 && route.includes('aria-label="Удалить точку: Город выгрузки 2"') && !route.includes('Удалить точку: Город загрузки'));
    check('страница: зелёные пилюли города и кузова, строк адреса без пилюль нет (0.14.2)',
      /data-pill-field="LOADING-city"[\s\S]{0,400}--tag:#10b981[\s\S]{0,200}Подольск/.test(html) && /data-pill-field="UNLOADING-city"[\s\S]{0,400}Тула/.test(html)
      && /data-pill-field="vehicleType"[\s\S]{0,400}--tag:#10b981[\s\S]{0,200}Рефрижератор/.test(html)
      && html.includes('Тип кузова') && !html.includes('Тип ТС')
      && !html.includes('aria-label="Адрес загрузки"') && !html.includes('aria-label="Адрес выгрузки"'), html.slice(html.indexOf('data-pill-field'), html.indexOf('data-pill-field') + 600));
    const executor = html.slice(html.indexOf('data-order-section="Исполнитель"'));
    check('страница: «Есть прицеп» отмечен, номер прицепа — под госномером',
      /<input(?=[^>]*data-order-trailer)(?=[^>]*checked="")[^>]*>/.test(html) && /aria-label="Номер прицепа"[^>]*value="ВЕ 1234 50"/.test(html)
      && executor.indexOf('aria-label="Госномер"') > 0 && executor.indexOf('data-order-trailer') > executor.indexOf('aria-label="Госномер"')
      && executor.indexOf('aria-label="Номер прицепа"') > executor.indexOf('data-order-trailer'));
    // Поиск в шапке фильтрует на клиенте — проверяем, что поля в него входят.
    const filt = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/lib/order-filters.ts'), 'utf8');
    check('поиск заявок учитывает точки маршрута и номер прицепа', ['o.loadingStops', 'o.unloadingStops', 'x.city, x.street, x.contact', 'o.trailerPlate'].every((x) => filt.includes(x)));
    o = await action('deleteOrderStop', [uStop2.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('лишняя точка выгрузки удалена', o.data?.ok === true && o.data.order.unloadingStops.length === 1 && o.data.order.unloadingStops[0].id === uStop.id, JSON.stringify(o.data?.order?.unloadingStops));
    await action('updateOrderStop', [lStop.id, { city: 'Москва' }], { cookie: MGR1o, path: `/orders/${num}` });
    o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван', hasTrailer: false, trailerPlate: 'ВЕ 1234 50' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('снятие «Есть прицеп» номер не стирает (0.14.3)', o.data?.ok === true && o.data.order.hasTrailer === false && o.data.order.trailerPlate === 'ВЕ 1234 50', JSON.stringify(o.data?.order));
    op = await page(`/orders/${num}`, MGR1o);
    html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    check('без прицепа — строки «Номер прицепа» нет', !html.includes('aria-label="Номер прицепа"') && !html.includes('ВЕ 1234 50') && /<input(?=[^>]*data-order-trailer)(?![^>]*checked="")[^>]*>/.test(html));
    // Флажок снова (как на странице — без поля номера): номер возвращается.
    o = await action('updateOrder', [created.id, { hasTrailer: true }], { cookie: MGR1o, path: `/orders/${num}` });
    check('флажок «Есть прицеп» снова — номер на месте', o.data?.ok === true && o.data.order.hasTrailer === true && o.data.order.trailerPlate === 'ВЕ 1234 50', JSON.stringify(o.data?.order));
    o = await action('updateOrder', [created.id, { hasTrailer: true, trailerPlate: '' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('номер прицепа стирается только вручную', o.data?.ok === true && o.data.order.trailerPlate === null, JSON.stringify(o.data?.order));
    await action('updateOrder', [created.id, { hasTrailer: false }], { cookie: MGR1o, path: `/orders/${num}` });

    // Номер заявки меняется кликом по номеру в шапке.
    check('номер в шапке — кнопка изменения', /data-order-number[^>]*>№<!-- -->/.test(html) || /title="Изменить номер заявки"/.test(html));
    const taken = (await db.query('select number from "Order" where id<>$1 order by number limit 1', [created.id])).rows[0].number;
    o = await action('setOrderNumber', [created.id, taken], { cookie: MGR1o, path: `/orders/${num}` });
    check('занятый номер — ошибка', o.data?.ok === false && o.data.error === `Заявка №${taken} уже есть — укажите другой номер`, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, 0], { cookie: MGR1o, path: `/orders/${num}` });
    check('номер 0 — ошибка', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, 105], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не меняет номер', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, num], { cookie: MGR1o, path: `/orders/${num}` });
    check('тот же номер — без изменений и без записи', o.data?.ok === true && Number((await db.query(`select count(*) from "LeadEvent" where "orderId"=$1 and changes::text like '%Номер заявки%'`, [created.id])).rows[0].count) === 0, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, 105], { cookie: MGR1o, path: `/orders/${num}` });
    check('номер изменён на 105', o.data?.ok === true && o.data.order.number === 105, JSON.stringify(o.data));
    op = await page('/orders/105', MGR1o);
    check('заявка открывается по новому номеру, смена номера в чаттер не пишется (0.14.2)', op.status === 200 && op.html.includes('№<!-- -->105') && !op.html.includes('Номер заявки<')
      && Number((await db.query(`select count(*) from "LeadEvent" where "orderId"=$1 and changes::text like '%Номер заявки%'`, [created.id])).rows[0].count) === 0, op.status);
    // Старые записи 0.14.1 о смене номера в чаттере не показываются.
    await db.query(`insert into "LeadEvent" (id, "leadId", "orderId", "authorId", changes, "createdAt") values ('legacy-num-ev', $1, $2, $3, $4::jsonb, now())`,
      [greb.id, created.id, m1, JSON.stringify([{ field: 'Номер заявки', from: '5', to: '105' }])]);
    op = await page('/orders/105', MGR1o);
    check('старая запись «Номер заявки» в чаттере скрыта', op.status === 200 && !op.html.includes('Номер заявки<') && !op.html.includes('data-feed-id="legacy-num-ev"'));
    check('старый номер — 404', (await page(`/orders/${num}`, MGR1o)).status === 404);
    p1 = await page('/leads/' + greb.id, MGR1o);
    check('смена номера не попадает в чаттер лида', !p1.html.includes('Номер заявки') && p1.html.includes('href="/orders/105?from=lead"'));
    o = await action('setOrderNumber', [created.id, num], { cookie: ADMIN, path: '/orders/105' });
    check('админ возвращает прежний номер', o.data?.ok === true && o.data.order.number === num, JSON.stringify(o.data));

    // Картинка в чаттере открывается в просмотрщике, а не в новой вкладке.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const fdi = new FormData();
    fdi.append('file', new Blob([png], { type: 'image/png' }), 'фото.png');
    fdi.append('orderId', created.id);
    const upi = await (await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdi, headers: { Cookie: MGR1o } })).json();
    o = await action('addComment', [greb.id, 'Фото груза', [upi.attachment?.id], created.id], { cookie: MGR1o, path: `/orders/${num}` });
    op = await page(`/orders/${num}`, MGR1o);
    html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    const tile = html.slice(html.lastIndexOf('<a', html.indexOf('data-image-tile')), html.indexOf('data-image-tile') + 40);
    check('картинка в чаттере — плитка просмотрщика без target=_blank', o.data?.ok === true && html.includes('data-image-tile') && !tile.includes('target="_blank"') && tile.includes(`/api/attachments/${upi.attachment?.id}`), tile);
    check('просмотрщик закрыт до клика', !html.includes('data-image-viewer'));
    await action('deleteFeedItem', [greb.id, 'note', o.data?.item?.id, created.id], { cookie: MGR1o, path: `/orders/${num}` });

    // PDF открывается в том же просмотрщике (0.15.3): во фрейме, только на страницах CRM.
    {
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
      const fdp = new FormData();
      fdp.append('file', new Blob([pdf], { type: 'application/pdf' }), 'Договор.pdf');
      fdp.append('orderId', created.id);
      const upp = await (await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdp, headers: { Cookie: MGR1o } })).json();
      const pc = await action('addComment', [greb.id, 'Договор', [upp.attachment?.id], created.id], { cookie: MGR1o, path: `/orders/${num}` });
      op = await page(`/orders/${num}`, MGR1o);
      const ph = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
      const ptile = ph.slice(ph.lastIndexOf('<a', ph.indexOf('data-pdf-tile')), ph.indexOf('data-pdf-tile') + 40);
      check('PDF в чаттере — плитка просмотрщика (0.15.3)', pc.data?.ok === true && ptile.includes(`/api/attachments/${upp.attachment?.id}`) && ptile.includes('cursor-zoom-in'), ptile || JSON.stringify(upp));
      const fr = await fetch(`${BASE}/api/attachments/${upp.attachment?.id}`, { headers: { Cookie: MGR1o } });
      check('PDF отдаётся для фрейма: inline, SAMEORIGIN, frame-ancestors self',
        fr.status === 200 && fr.headers.get('content-type') === 'application/pdf' && (fr.headers.get('content-disposition') ?? '').startsWith('inline')
          && fr.headers.get('x-frame-options') === 'SAMEORIGIN' && (fr.headers.get('content-security-policy') ?? '').includes("frame-ancestors 'self'"),
        `${fr.status} ${fr.headers.get('content-type')} ${fr.headers.get('x-frame-options')} ${fr.headers.get('content-security-policy')}`);
      const fr2 = await fetch(`${BASE}/api/attachments/${upp.attachment?.id}`, { headers: { Cookie: MGR2o } });
      check('чужой менеджер PDF не видит', fr2.status === 404, fr2.status);
      check('страницы CRM по-прежнему нельзя встроить (DENY)', op.headers?.get?.('x-frame-options') === 'DENY' || (await fetch(`${BASE}/orders/${num}`, { headers: { Cookie: MGR1o } })).headers.get('x-frame-options') === 'DENY');
      await action('deleteFeedItem', [greb.id, 'note', pc.data?.item?.id, created.id], { cookie: MGR1o, path: `/orders/${num}` });
    }

    console.log('\n▶ Аватар компании (0.14.2)');
    const logoForm = (blob, name) => { const f = new FormData(); f.append('file', blob, name); return f; };
    const postLogo = (cookie, blob, name = 'logo.png') => fetch(`${BASE}/api/leads/${greb.id}/logo`, { method: 'POST', body: logoForm(blob, name), headers: { Cookie: cookie } });
    let lr = await postLogo(MGR2o, new Blob([png], { type: 'image/png' }));
    check('чужой менеджер не загружает аватар — 403', lr.status === 403, lr.status);
    lr = await postLogo(MGR1o, new Blob(['<svg/>'], { type: 'image/png' }), 'x.png');
    check('не картинка (по содержимому) — 400', lr.status === 400 && (await lr.json()).error === 'Нужна картинка PNG, JPG или WebP', lr.status);
    lr = await postLogo(MGR1o, new Blob([png, new Uint8Array(2 * 1024 * 1024)], { type: 'image/png' }));
    check('больше 2 МБ — 413', lr.status === 413, lr.status);
    lr = await postLogo(MGR1o, new Blob([png], { type: 'image/png' }));
    let lj = await lr.json();
    let lk = (await db.query('select "logoKey" k, "logoMime" m from "Lead" where id=$1', [greb.id])).rows[0];
    check('аватар загружен', lr.status === 200 && lj.ok === true && lj.logoUrl === `/api/leads/${greb.id}/logo?v=${lk.k}` && lk.m === 'image/png' && fs.existsSync(path.join(UPLOADS, 'logos', lk.k)), JSON.stringify(lj));
    const firstKey = lk.k;
    let lg = await fetch(`${BASE}${lj.logoUrl}`, { headers: { Cookie: MGR2o } });
    check('аватар виден и другому менеджеру (как название в «Клиентах»)', lg.status === 200 && lg.headers.get('content-type') === 'image/png' && String(lg.headers.get('cache-control')).includes('immutable'), lg.status);
    lg = await fetch(`${BASE}${lj.logoUrl}`, { redirect: 'manual' });
    check('без входа аватар не отдаётся', lg.status !== 200, lg.status);
    op = await page('/leads/' + greb.id, MGR1o);
    check('страница лида: аватар в шапке', op.html.includes(`src="${lj.logoUrl}"`) && op.html.includes('data-company-logo-editor'));
    op = await page('/leads', MGR1o);
    html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    check('канбан: аватара на карточке нет (0.14.5)', html.includes(`data-lead-card="${greb.id}"`) && !html.includes(`src="${lj.logoUrl}"`) && !html.includes('data-company-logo'));
    op = await page('/clients', MGR2o);
    check('«Клиенты»: аватар у компании (и у чужой)', op.html.includes(`src="${lj.logoUrl}"`));
    lr = await postLogo(MGR1o, new Blob([png], { type: 'image/png' }), 'new.png');
    lj = await lr.json();
    lk = (await db.query('select "logoKey" k from "Lead" where id=$1', [greb.id])).rows[0];
    check('замена аватара: новый ключ, старый файл удалён', lj.ok === true && lk.k !== firstKey && !fs.existsSync(path.join(UPLOADS, 'logos', firstKey)) && fs.existsSync(path.join(UPLOADS, 'logos', lk.k)));
    lr = await fetch(`${BASE}/api/leads/${greb.id}/logo`, { method: 'DELETE', headers: { Cookie: MGR2o } });
    check('чужой менеджер не удаляет аватар', lr.status === 403, lr.status);
    lr = await fetch(`${BASE}/api/leads/${greb.id}/logo`, { method: 'DELETE', headers: { Cookie: MGR1o } });
    const lkAfter = (await db.query('select "logoKey" k from "Lead" where id=$1', [greb.id])).rows[0];
    check('удаление аватара', lr.status === 200 && lkAfter.k === null && !fs.existsSync(path.join(UPLOADS, 'logos', lk.k)));
    op = await page('/leads/' + greb.id, MGR1o);
    check('без аватара — значок и «Загрузить аватар компании»', !op.html.includes('data-company-logo=') && op.html.includes('aria-label="Загрузить аватар компании"'));
  }

  p1 = await page('/clients', ADMIN);
  check('админ видит всех клиентов', p1.html.includes(GREB) && p1.html.includes('СтройГрупп'));
  p1 = await page('/leads/' + greb.id, MGR1o);
  check('карточка клиента с его заявками', p1.status === 200 && p1.html.includes('Заявки клиента') && p1.html.includes(`data-order-row="${created.number}"`), p1.status);
  p1 = await page('/leads/' + greb.id, MGR2o);
  check('чужой менеджер не видит заявки клиента', p1.html.includes('Нет доступа к карточке клиента') && !p1.html.includes('data-order-row='));
  p1 = await page('/leads', MGR1o);
  check('на доске видно число заявок по лиду', p1.html.includes('title="Заявки по лиду"'));

  o = await action('deleteLead', [greb.id], { cookie: MGR1o });
  check('лид с заявками удалить нельзя', o.data?.ok === false && String(o.data.error).includes('заявки'), JSON.stringify(o.data));
  o = await action('deleteOrder', [created.id], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не удаляет заявку', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('deleteOrder', [created.id], { cookie: MGR1o, path: '/orders' });
  check('удаление заявки', o.data?.ok === true, JSON.stringify(o.data));
  check('с заявкой удалены её чаттер и файлы (БД и диск)', Number((await db.query('select (select count(*) from "Comment" where "orderId"=$1) + (select count(*) from "Attachment" where "orderId"=$1) + (select count(*) from "LeadEvent" where "orderId"=$1) n', [created.id])).rows[0].n) === 0
    && !fs.existsSync(globalThis.__orderFile));
  p1 = await page('/clients', MGR1o);
  check('после удаления заявки клиент остаётся в базе', p1.html.includes(GREB));

  console.log('\n▶ 0.14: номер, перевозчик, таблица «Заявки», поиск в шапке');
  {
    const maxNum = Number((await db.query('select max(number) m from "Order"')).rows[0].m);
    const base = { ...input, cargo: null, weightTons: null, vehicleType: null, clientRate: null, carrierRate: null, driverName: null, driverPhone: null, vehiclePlate: null, comment: null };
    let r = await action('createOrder', [greb.id, { ...base, number: maxNum + 1, carrierName: 'ООО «Тест-Перевоз»', carrierInn: '77 0123 4567', carrierContact: 'Олег, +7 900 000-00-01' }], { cookie: MGR1o, path: '/orders' });
    const manual = r.data?.order;
    check('заявка с указанным номером', r.data?.ok === true && manual.number === maxNum + 1 && manual.status === 'NEW', JSON.stringify(r.data));
    check('ИНН и контакт перевозчика сохранены', manual?.carrierInn === '7701234567' && manual.carrierContact === 'Олег, +7 900 000-00-01' && manual.carrierName === 'ООО «Тест-Перевоз»', JSON.stringify(manual));
    r = await action('createOrder', [greb.id, { ...base, number: maxNum + 1 }], { cookie: MGR1o, path: '/orders' });
    check('занятый номер — ошибка', r.data?.error === `Заявка №${maxNum + 1} уже есть — укажите другой номер`, JSON.stringify(r.data));
    for (const bad of [0, -3, 1.5, 'abc']) {
      r = await action('createOrder', [greb.id, { ...base, number: bad }], { cookie: MGR1o, path: '/orders' });
      check(`некорректный номер ${JSON.stringify(bad)} — ошибка`, r.data?.error === 'Номер заявки — целое число от 1', JSON.stringify(r.data));
    }
    r = await action('createOrder', [greb.id, { ...base, carrierInn: '123' }], { cookie: MGR1o, path: '/orders' });
    check('ИНН перевозчика не 10/12 цифр — ошибка', r.data?.error === 'ИНН перевозчика — 10 или 12 цифр', JSON.stringify(r.data));
    // Следующий по порядку номер пропускает занятый вручную.
    await db.query(`select setval(pg_get_serial_sequence('"Order"', 'number'), $1)`, [maxNum]);
    r = await action('createOrder', [greb.id, { ...base, number: null }], { cookie: MGR1o, path: '/orders' });
    const auto = r.data?.order;
    check('номер не указан — следующий, занятый пропущен', r.data?.ok === true && auto.number === maxNum + 2, JSON.stringify(auto?.number));

    let op = await page('/orders', MGR1o);
    const table = op.html.slice(op.html.indexOf('data-orders-table'), op.html.indexOf('</table>'));
    const heads = [...table.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    check('колонки «Заявок»: Номер, Дата создания, Продавец, Клиент, Маршрут, Перевозчик, Статус, Маржа, Всего',
      heads.join('|') === 'Номер|Дата создания|Продавец|Клиент|Маршрут|Перевозчик|Статус|Маржа|Всего', heads.join('|'));
    {
      // Маршрут в списке (0.15.0): «Москва → Владимир» и плашка «+1» за вторую выгрузку.
      const seeded = (await db.query(`select o.number from "Order" o join "OrderStop" s on s."orderId"=o.id where s.kind='UNLOADING' and s.city='Нижний Новгород' limit 1`)).rows[0]?.number;
      const flat = table.replace(/<!-- -->/g, '');
      const rowOf = (n) => { const i = flat.indexOf(`data-order-row="${n}"`); return i < 0 ? '' : flat.slice(i, flat.indexOf('</tr>', i)); };
      const row2 = rowOf(seeded);
      const rowM = rowOf(manual.number);
      check('список: маршрут «Москва → Владимир» и «+1» за лишнюю точку (0.15.0)',
        /data-order-row-route[\s\S]*Москва <span[^>]*>→<\/span> Владимир/.test(row2) && /data-order-row-route-extra[^>]*>\+1</.test(row2),
        row2.slice(row2.indexOf('data-order-row-route'), row2.indexOf('data-order-row-route') + 400));
      check('список: у заявки с одной точкой каждого вида нет «+N»', rowM.includes('data-order-row-route') && rowM.includes('→') && !rowM.includes('data-order-row-route-extra'), rowM.slice(0, 300));
      const foot0 = flat.slice(flat.indexOf('data-orders-totals'));
      check('итоги: colSpan учитывает колонку «Маршрут»', foot0.includes('colSpan="7"') || foot0.includes('colspan="7"'), foot0.slice(0, 200));
    }
    check('в строке — перевозчик и дата создания', table.includes('ООО «Тест-Перевоз»') && /\d{2}\.\d{2}\.\d{4}/.test(table));
    const mine = (await db.query(`select coalesce(sum("clientRate"),0)::numeric(14,2)::text s, count(*)::int n from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1`, [m1])).rows[0];
    const sumText = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: Number(mine.s) % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(Number(mine.s));
    const foot = table.slice(table.indexOf('data-orders-totals')).replace(/<!-- -->/g, '');
    check('итоги внизу таблицы: число заявок и «Всего»', foot.includes(`>${mine.n}</span>`) && new RegExp(`data-orders-total-sum[^>]*>${sumText} ₽`).test(foot) && foot.includes('data-orders-total-margin'), `${mine.n} ${sumText} ${foot.slice(0, 300)}`);
    check('сверху нет поиска, дат загрузки и плашек «Оборот/Маржа»', !op.html.includes('Дата загрузки с') && !op.html.includes('Поиск: №, клиент, адрес, водитель') && !op.html.includes('Оборот: ') && op.html.includes('data-order-status-filter'));
    op = await page('/clients', MGR1o);
    check('«Клиенты»: поиск в шапке, над таблицей поля нет', op.html.includes('aria-label="Поиск клиентов"') && !op.html.includes('Поиск: компания, контакт, телефон, менеджер'));
    op = await page('/profile', MGR1o);
    check('поиск в шапке есть и на других страницах (ведёт к лидам)', op.html.includes('placeholder="Поиск лидов — Enter"'));
    op = await page(`/orders/${manual.number}`, MGR1o);
    check('страница заявки: ИНН и контакт перевозчика', /aria-label="ИНН перевозчика"[^>]*value="7701234567"/.test(op.html) && /aria-label="Контакт перевозчика"[^>]*value="Олег, \+7 900 000-00-01"/.test(op.html));
    o = await action('updateOrder', [manual.id, { carrierInn: '' }], { cookie: MGR1o, path: `/orders/${manual.number}` });
    check('ИНН перевозчика можно очистить', o.data?.ok === true && o.data.order.carrierInn === null, JSON.stringify(o.data?.order?.carrierInn));
    // E-mail перевозчика (0.15.4).
    {
      r = await action('createOrder', [greb.id, { ...base, carrierEmail: '  Info@Perevoz.RU ' }], { cookie: MGR1o, path: '/orders' });
      const em = r.data?.order;
      check('E-mail перевозчика при создании (в нижнем регистре) (0.15.4)', r.data?.ok === true && em.carrierEmail === 'info@perevoz.ru', JSON.stringify(r.data?.order?.carrierEmail ?? r.data));
      r = await action('createOrder', [greb.id, { ...base, carrierEmail: 'не почта' }], { cookie: MGR1o, path: '/orders' });
      check('некорректный e-mail перевозчика при создании — ошибка', r.data?.error === 'Некорректный e-mail перевозчика', JSON.stringify(r.data));
      r = await action('updateOrder', [em.id, { carrierEmail: 'a@b' }], { cookie: MGR1o, path: `/orders/${em.number}` });
      check('некорректный e-mail перевозчика при правке — ошибка', r.data?.error === 'Некорректный e-mail перевозчика', JSON.stringify(r.data));
      r = await action('updateOrder', [em.id, { carrierEmail: 'Logist@Carrier.ru' }], { cookie: MGR1o, path: `/orders/${em.number}` });
      check('E-mail перевозчика меняется на странице заявки', r.data?.ok === true && r.data.order.carrierEmail === 'logist@carrier.ru', JSON.stringify(r.data?.order?.carrierEmail ?? r.data));
      const pe = await page(`/orders/${em.number}`, MGR1o);
      const ex = pe.html.slice(pe.html.indexOf('data-order-section="Исполнитель"'));
      check('строка «E-mail перевозчика» в «Исполнителе» под контактом', /aria-label="E-mail перевозчика"[^>]*value="logist@carrier.ru"/.test(ex) && ex.indexOf('data-row="E-mail перевозчика"') > ex.indexOf('data-row="Контакт перевозчика"'), ex.slice(0, 300));
      r = await action('updateOrder', [em.id, { carrierEmail: '' }], { cookie: MGR1o, path: `/orders/${em.number}` });
      check('E-mail перевозчика можно очистить', r.data?.ok === true && r.data.order.carrierEmail === null, JSON.stringify(r.data?.order?.carrierEmail ?? r.data));
      await action('deleteOrder', [em.id], { cookie: MGR1o, path: '/orders' });
    }

    // Дата создания заявки (0.15.1): при создании и на странице заявки.
    {
      const mskDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
      const mskTime = (d) => new Date(d).toLocaleTimeString('sv-SE', { timeZone: 'Europe/Moscow' });
      const daysAgo = (n) => mskDay(Date.now() - n * 86400000);
      const ru = (day) => day.split('-').reverse().join('.');
      const today = daysAgo(0);
      check('без даты создания — сегодня (0.15.1)', mskDay(manual.createdAt) === today, manual.createdAt);
      r = await action('createOrder', [greb.id, { ...base, createdAt: daysAgo(20) }], { cookie: MGR1o, path: '/orders' });
      const dated = r.data?.order;
      check('заявка с датой создания в прошлом', r.data?.ok === true && mskDay(dated.createdAt) === daysAgo(20), JSON.stringify(r.data?.order?.createdAt ?? r.data));
      r = await action('createOrder', [greb.id, { ...base, createdAt: daysAgo(-1) }], { cookie: MGR1o, path: '/orders' });
      check('дата создания позже сегодняшней — ошибка', r.data?.error === 'Дата создания не может быть позже сегодняшней', JSON.stringify(r.data));
      for (const bad of ['2026-02-30', '03.12.2026', 5]) {
        r = await action('createOrder', [greb.id, { ...base, createdAt: bad }], { cookie: MGR1o, path: '/orders' });
        check(`некорректная дата создания ${JSON.stringify(bad)} — ошибка`, r.data?.error === '«Дата создания» — некорректная дата', JSON.stringify(r.data));
      }
      const timeBefore = mskTime(manual.createdAt);
      const eventsBefore = Number((await db.query('select count(*) from "LeadEvent" where "orderId"=$1', [manual.id])).rows[0].count);
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(5)], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('дату создания можно изменить; время суток прежнее', r.data?.ok === true && mskDay(r.data.order.createdAt) === daysAgo(5) && mskTime(r.data.order.createdAt) === timeBefore, JSON.stringify(r.data?.order?.createdAt ?? r.data));
      const eventsAfter = Number((await db.query('select count(*) from "LeadEvent" where "orderId"=$1', [manual.id])).rows[0].count);
      check('смена даты создания не пишется в чаттер', eventsAfter === eventsBefore, `${eventsBefore} → ${eventsAfter}`);
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(-2)], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('новая дата создания в будущем — ошибка', r.data?.error === 'Дата создания не может быть позже сегодняшней', JSON.stringify(r.data));
      r = await action('setOrderCreatedAt', [manual.id, ''], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('пустая дата создания — ошибка', r.data?.error === 'Укажите дату создания', JSON.stringify(r.data));
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(1)], { cookie: MGR2o, path: `/orders/${manual.number}` });
      check('чужой менеджер не меняет дату создания', r.data?.error === 'Нет доступа к этой заявке', JSON.stringify(r.data));
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(3)], { cookie: ADMIN, path: `/orders/${manual.number}` });
      check('Admin меняет дату создания', r.data?.ok === true && mskDay(r.data.order.createdAt) === daysAgo(3), JSON.stringify(r.data?.order?.createdAt ?? r.data));
      r = await action('updateOrder', [manual.id, { createdAt: daysAgo(1) }], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('дата создания через updateOrder — ошибка', r.data?.error === 'Некорректное поле заявки', JSON.stringify(r.data));
      const dbDay = mskDay((await db.query('select "createdAt" c from "Order" where id=$1', [manual.id])).rows[0].c);
      check('дата создания сохранена в БД', dbDay === daysAgo(3), dbDay);
      let pg = await page(`/orders/${manual.number}`, MGR1o);
      const sub = pg.html.slice(pg.html.indexOf('data-order-subtitle'), pg.html.indexOf('data-order-subtitle') + 1500).replace(/<!-- -->/g, '');
      const ruMonth = new Date(`${daysAgo(3)}T12:00:00+03:00`).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: 'short', year: 'numeric' });
      check('шапка заявки: «Создана …» — кнопка с новой датой', /<button[^>]*data-order-created[^>]*>Создана /.test(sub) && sub.includes(ruMonth), `${ruMonth} ${sub.slice(0, 400)}`);
      const route0 = pg.html.slice(pg.html.indexOf('data-order-section="Маршрут"'));
      check('карточка «Маршрут»: первая строка «Дата заявки» с датой (0.15.2)',
        new RegExp(`aria-label="Дата заявки"[^>]*value="${daysAgo(3)}"`).test(route0) && route0.indexOf('data-row="Дата заявки"') > 0 && route0.indexOf('data-row="Дата заявки"') < route0.indexOf('data-row="Город загрузки"'),
        route0.slice(0, 600));
      pg = await page('/orders', MGR1o);
      const flat = pg.html.replace(/<!-- -->/g, '');
      const at = flat.indexOf(`data-order-row="${manual.number}"`);
      const row = at < 0 ? '' : flat.slice(at, flat.indexOf('</tr>', at));
      check('список: «Дата создания» — новая дата', row.includes(ru(daysAgo(3))), row.slice(0, 400));
      if (dated) await action('deleteOrder', [dated.id], { cookie: MGR1o, path: '/orders' });
    }

    // Копия заявки (0.15.3): все поля и точки, новый номер, «Новая», сегодня, без чаттера.
    {
      await action('updateOrder', [manual.id, { carrierEmail: 'oleg@perevoz.ru', cargo: 'Плитка', weightTons: 12.5, volumeM3: 40, vehicleType: 'Тент', clientRate: 132000, carrierRate: 104000, carrierVat: 'NONE', driverName: 'Иван', driverPhone: '+7 900 111-22-33', vehiclePlate: 'А001АА 77', hasTrailer: true, trailerPlate: 'АВ 1234 77', comment: 'Хрупкое', loadingDate: '2026-12-10', unloadingDate: '2026-12-11' }], { cookie: MGR1o, path: `/orders/${manual.number}` });
      await action('setOrderStatus', [manual.id, 'LOADED'], { cookie: MGR1o, path: `/orders/${manual.number}` });
      const src = (await action('addOrderStop', [manual.id, 'UNLOADING'], { cookie: MGR1o, path: `/orders/${manual.number}` })).data?.order;
      const extra = src?.unloadingStops?.[1];
      if (extra) await action('updateOrderStop', [extra.id, { city: 'Ясногорск', street: 'Лесная 3', contact: 'Анна' }], { cookie: MGR1o, path: `/orders/${manual.number}` });
      const before = (await action('updateOrder', [manual.id, {}], { cookie: MGR1o, path: `/orders/${manual.number}` })).data?.order;
      const leadEvents0 = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [greb.id])).rows[0].count);
      const maxBefore = Number((await db.query('select max(number) m from "Order"')).rows[0].m);
      r = await action('copyOrder', [manual.id], { cookie: MGR1o, path: `/orders/${manual.number}` });
      const copy = r.data?.order;
      const pick = (o) => o && JSON.stringify({
        f: ['cargo', 'weightTons', 'volumeM3', 'vehicleType', 'clientRate', 'carrierRate', 'clientVat', 'carrierVat', 'carrierName', 'carrierInn', 'carrierContact', 'carrierEmail', 'hasTrailer', 'trailerPlate', 'driverName', 'driverPhone', 'vehiclePlate', 'comment', 'loadingDate', 'unloadingDate'].map((k) => o[k]),
        l: o.loadingStops.map((x) => [x.city, x.cityId, x.street, x.contact]),
        u: o.unloadingStops.map((x) => [x.city, x.cityId, x.street, x.contact]),
        c: o.client.id,
      });
      check('копия заявки: новый номер, «Новая», сегодня (0.15.3)', r.data?.ok === true && copy.id !== manual.id && copy.number > maxBefore && copy.status === 'NEW'
        && new Date(copy.createdAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }) === new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }), JSON.stringify(r.data?.order ? { n: copy.number, s: copy.status, c: copy.createdAt } : r.data));
      check('копия: все поля, точки маршрута по порядку и клиент совпадают', before && copy && pick(copy) === pick(before) && copy.unloadingStops.length === 2, `${pick(before)}\n${pick(copy)}`);
      const copyEvents = Number((await db.query('select (select count(*) from "LeadEvent" where "orderId"=$1) + (select count(*) from "Comment" where "orderId"=$1) + (select count(*) from "Attachment" where "orderId"=$1) n', [copy?.id])).rows[0].n);
      const leadEvents1 = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [greb.id])).rows[0].count);
      check('копия: чаттер и файлы не копируются, в чаттеры ничего не пишется', copyEvents === 0 && leadEvents1 === leadEvents0, `${copyEvents} ${leadEvents0}→${leadEvents1}`);
      check('исходная заявка не изменилась', pick((await action('updateOrder', [manual.id, {}], { cookie: MGR1o, path: `/orders/${manual.number}` })).data?.order) === pick(before));
      r = await action('copyOrder', [manual.id], { cookie: MGR2o, path: `/orders/${manual.number}` });
      check('чужой менеджер не копирует заявку', r.data?.error === 'Нет доступа к этой заявке', JSON.stringify(r.data));
      r = await action('copyOrder', ['nope'], { cookie: MGR1o, path: '/orders' });
      check('копия несуществующей заявки — ошибка', r.data?.error === 'Заявка не найдена', JSON.stringify(r.data));
      const pgc = await page(`/orders/${manual.number}`, MGR1o);
      check('кнопка «Копировать заявку» слева от статусов', pgc.html.includes('data-order-copy') && pgc.html.indexOf('data-order-copy') < pgc.html.indexOf('data-order-status-strip') && pgc.html.includes('Копировать заявку'));
      if (copy) await action('deleteOrder', [copy.id], { cookie: MGR1o, path: '/orders' });
    }

    // Листание заявок «‹ N из M ›» (0.15.5): как в «Заявках» (новые сверху).
    {
      const nums = (await db.query(`select o.number from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1 order by o.number desc`, [m1])).rows.map((x) => x.number);
      const flat = (h) => h.replace(/<!-- -->/g, '');
      const pagerOf = (h) => { const f = flat(h); const i = f.indexOf('data-order-pager'); return i < 0 ? '' : f.slice(f.lastIndexOf('<div', i), f.indexOf('</div>', i) + 6); };
      const mid = Math.min(1, nums.length - 1);
      let pp = await page(`/orders/${nums[mid]}`, MGR1o);
      let pg = pagerOf(pp.html);
      check(`заявки листаются: «${mid + 1} из ${nums.length}» и соседи (0.15.5)`, nums.length >= 3 && pg.includes(`${mid + 1} из ${nums.length}`)
        && pg.includes(`href="/orders/${nums[mid - 1]}"`) && pg.includes(`href="/orders/${nums[mid + 1]}"`) && pg.includes('aria-label="Соседние заявки"')
        && pg.includes(`title="Предыдущая заявка: №${nums[mid - 1]}"`), pg);
      pp = await page(`/orders/${nums[0]}`, MGR1o);
      pg = pagerOf(pp.html);
      check('на первой (самой новой) заявке «‹» неактивна', pg.includes(`1 из ${nums.length}`) && !pg.includes('data-pager="prev"') && pg.includes('title="Это первая заявка"') && pg.includes(`href="/orders/${nums[1]}"`), pg);
      pp = await page(`/orders/${nums[nums.length - 1]}`, MGR1o);
      pg = pagerOf(pp.html);
      check('на последней заявке «›» неактивна', pg.includes(`${nums.length} из ${nums.length}`) && !pg.includes('data-pager="next"') && pg.includes('title="Это последняя заявка"'), pg);
      pp = await page(`/orders/${nums[mid]}`, ADMIN);
      check('Admin листает заявки менеджера этой заявки', pagerOf(pp.html).includes(`${mid + 1} из ${nums.length}`), pagerOf(pp.html));
      pp = await page(`/orders/${nums[mid]}`, MGR2o);
      check('чужой менеджер: нет доступа и нет листания', pp.html.includes('Нет доступа к заявке') && !pp.html.includes('data-order-pager'));
      const lid = (await db.query(`select o."leadId" id, count(*) over (partition by o."leadId") c from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1 order by c desc, o.number desc limit 1`, [m1])).rows[0].id;
      const ln = (await db.query(`select number from "Order" where "leadId"=$1 order by number desc`, [lid])).rows.map((x) => x.number);
      pp = await page(`/orders/${ln[0]}?from=lead`, MGR1o);
      pg = pagerOf(pp.html);
      check(`из карточки лида — только заявки клиента («1 из ${ln.length}»), ссылки с ?from=lead`, pg.includes(`1 из ${ln.length}`)
        && (ln.length < 2 || pg.includes(`href="/orders/${ln[1]}?from=lead"`)) && ln.length < nums.length, `${ln.join()} | ${pg}`);
      pp = await page('/leads/' + greb.id, MGR1o);
      // Маржа как в рабочем реестре (0.15.7): точно, без промежуточных
      // округлений, одно округление до копеек в конце.
      for (const [cr, kr, kv, want] of [[124000, 96000, 'NONE', '4\u00a0229,51'], [80000, 67000, 'VAT22', '7\u00a0991,80']]) {
        r = await action('createOrder', [greb.id, { ...base, clientRate: cr, carrierRate: kr, carrierVat: kv }], { cookie: MGR1o, path: '/orders' });
        const rm = r.data?.order;
        const rp = await page(`/orders/${rm?.number}`, MGR1o);
        const rl = flat((await page('/orders', MGR1o)).html);
        const rrow = rl.slice(rl.indexOf(`data-order-row="${rm?.number}"`), rl.indexOf('</tr>', rl.indexOf(`data-order-row="${rm?.number}"`)));
        check(`маржа ${cr} / ${kr} (${kv}) = ${want.replace('\u00a0', ' ')} ₽ на странице и в списке (как в реестре, 0.15.7)`,
          new RegExp(`data-order-margin[^>]*>\\+ ${want} ₽`).test(flat(rp.html)) && new RegExp(`data-order-row-margin[^>]*>${want} ₽`).test(rrow), rrow.slice(rrow.indexOf('data-order-row-margin'), rrow.indexOf('data-order-row-margin') + 200));
        if (rm) await action('deleteOrder', [rm.id], { cookie: MGR1o, path: '/orders' });
      }
      // Итоги маржи (с 0.15.8; в 0.16.0 — «по месяцам»): внутри месяца точные
      // маржи складываются и округляются один раз. 4 заявки 130 000 (НДС 22%) /
      // 100 000 (Без НДС), все сегодня (один месяц): строка 4 918,0328 → 4 918,03;
      // сумма строк 19 672,12, итог месяца 19 672,1311 → 19 672,13.
      {
        r = await action('createLead', [{ company: 'ООО «Итоги маржи»', phone: '+7 900 111-22-33' }], { cookie: MGR1o });
        const tl = r.data?.lead;
        const made = [];
        for (let i = 0; i < 4; i++) {
          r = await action('createOrder', [tl?.id, { ...base, clientRate: 130000, carrierRate: 100000, carrierVat: 'NONE' }], { cookie: MGR1o, path: '/orders' });
          if (r.data?.order) made.push(r.data.order);
        }
        const lp = flat((await page('/leads/' + tl?.id, MGR1o)).html);
        check('итог маржи клиента за месяц — точный (19 672,13 при строках по 4 918,03)', made.length === 4
          && (lp.match(/data-order-row-margin[^>]*>4\u00a0918,03 ₽/g) ?? []).length === 4 && />19\u00a0672,13 ₽</.test(lp), lp.slice(lp.indexOf('Маржа'), lp.indexOf('Маржа') + 300));
        const cp = flat((await page('/clients', MGR1o)).html);
        const crow = tileOf(cp, tl?.id);
        check('плитка «Клиентов» — без маржи и оборота (0.16.2)', crow.length > 0 && !crow.includes('19\u00a0672,13') && !crow.includes('Маржа') && !crow.includes('Оборот'), crow.slice(-800));
        for (const o of made) await action('deleteOrder', [o.id], { cookie: MGR1o, path: '/orders' });
        if (tl) await action('deleteLead', [tl.id], { cookie: MGR1o });
      }

      // Итоги «по месяцам» (0.16.0) на 20 заявках рабочего реестра (только суммы):
      // месяцы 4 868,85 / 94 635,25 / 99 762,30 / 42 676,23 / 9 762,30 → 251 704,93.
      {
        const REG = {
          '2026-08': [['NONE', 86000, 64000]],
          '2026-09': [['NONE', 110000, 73000], ['VAT22', 250000, 210000], ['VAT22', 230000, 200000], ['VAT22', 100000, 90000], ['VAT22', 230000, 200000], ['VAT22', 80000, 70000], ['VAT22', 80000, 67000]],
          '2026-10': [['VAT22', 80000, 67000], ['NONE', 270000, 190000], ['NONE', 270000, 190000], ['NONE', 270000, 190000], ['NONE', 12000, 6000], ['VAT22', 230000, 200000]],
          '2026-11': [['VAT22', 45000, 40000], ['VAT22', 149000, 130000], ['NONE', 185000, 139000], ['VAT22', 170000, 140000]],
          '2026-12': [['VAT22', 16000, 7000], ['NONE', 63000, 46000]],
        };
        const WANT = { '2026-08': '4\u00a0868,85', '2026-09': '94\u00a0635,25', '2026-10': '99\u00a0762,30', '2026-11': '42\u00a0676,23', '2026-12': '9\u00a0762,30' };
        r = await action('createLead', [{ company: 'ООО «Реестр»', phone: '+7 900 222-33-44', inn: '7712345678', contactName: 'Пётр Реестров' }], { cookie: MGR1o });
        const rl = r.data?.lead;
        const made = [];
        for (const [month, rows] of Object.entries(REG)) {
          for (const [i, [kv, cr, kr]] of rows.entries()) {
            r = await action('createOrder', [rl?.id, { ...base, clientRate: cr, carrierRate: kr, carrierVat: kv, createdAt: `${month}-0${i + 1}` }], { cookie: MGR1o, path: '/orders' });
            if (r.data?.order) made.push(r.data.order);
          }
        }
        check('20 заявок реестра созданы с датами авг.–дек. 2026', made.length === 20 && made.every((o) => /^2026-(08|09|10|11|12)/.test(mskMonth(o.createdAt))), JSON.stringify(made.map((o) => o.createdAt).slice(0, 3)));
        const lp = flat((await page('/leads/' + rl?.id, MGR1o)).html);
        check('карточка клиента: маржа «по месяцам» 251 704,93 (сумма строк — 251 704,91)', />251\u00a0704,93 ₽</.test(lp), lp.slice(lp.indexOf('>Маржа<'), lp.indexOf('>Маржа<') + 200));
        // Тег клиента (0.16.2) — виден на плитке всем.
        r = await action('createLeadTag', [{ leadId: rl?.id, name: 'Реестровый', color: 'teal' }], { cookie: MGR1o, path: '/leads/' + rl?.id });
        check('тег клиенту «Реестр» добавлен', r.data?.ok === true, JSON.stringify(r.data));
        const regTagId = r.data?.tag?.id;
        const cp = flat((await page('/clients', MGR1o)).html);
        const crow = tileOf(cp, rl?.id);
        // Плитки «Клиентов» (0.16.1–0.16.2): по умолчанию — плитки; на плитке
        // компания, контакт, ИНН, теги, телефон, последняя заявка, менеджер;
        // этапа, сумм и итогов над плитками нет.
        check('«Клиенты» открываются плитками, переключатель «Плитки / Список»', cp.includes('data-client-tiles') && !cp.includes('data-clients-list')
          && /aria-pressed="true"[^>]*data-view-option="tiles"/.test(cp) && /aria-pressed="false"[^>]*data-view-option="list"/.test(cp) && cp.includes('aria-label="Вид списка клиентов"'));
        check('плитка: компания, контакт, ИНН, тег, телефон', crow.includes('>ООО «Реестр»<') && crow.includes('>Пётр Реестров<') && />7712345678</.test(crow.slice(crow.indexOf('data-client-inn')))
          && crow.includes('data-client-tags') && crow.includes('>Реестровый<') && crow.includes('+7 900 222-33-44'), crow.slice(0, 900));
        check('плитка: дата последней заявки и менеджер, открывается', crow.includes('Заявка 02.12.2026') && crow.includes('title="Менеджер"') && crow.includes('role="link"') && crow.includes('tabindex="0"'), crow.slice(-500));
        check('плитка: без этапа, заявок, в работе, оборота и маржи (0.16.2)', !/data-client-(orders|active|turnover|margin)/.test(crow) && !crow.includes('>Новый<') && !crow.includes('В работе') && !crow.includes('251\u00a0704,93') && !crow.includes('2\u00a0926\u00a0000'), crow.slice(0, 1500));
        const tilesArea = cp.slice(cp.indexOf('aria-label="Вид списка клиентов"'), cp.indexOf('data-client-tiles'));
        check('над плитками нет итогов (0.16.2), подсказка про чужих', !tilesArea.includes('Показано:') && !tilesArea.includes('Оборот:') && !tilesArea.includes('Маржа:')
          && tilesArea.includes('карточку клиента другого менеджера открыть нельзя'), tilesArea.replace(/<[^>]+>/g, ' ').slice(0, 300));
        const cpM2 = flat((await page('/clients', MGR2o)).html);
        const ftile = tileOf(cpM2, rl?.id);
        check('чужая плитка: замок, не открывается, сумм и числа заявок нет в данных', ftile.includes('aria-disabled="true"') && ftile.includes('Клиент другого менеджера — карточка недоступна')
          && !ftile.includes('role="link"') && !cpM2.includes('251\u00a0704,93') && !cpM2.includes('2926000') && !/\\"ordersCount\\":20/.test(cpM2) && ftile.includes('>ООО «Реестр»<'), ftile.slice(0, 600));
        check('чужая плитка: телефон и дата последней заявки видны (0.16.3)', ftile.includes('+7 900 222-33-44') && ftile.includes('Заявка 02.12.2026'), ftile.slice(-700));
        check('чужая плитка: контакт, ИНН и теги видны (0.16.2)', ftile.includes('>Пётр Реестров<') && />7712345678</.test(ftile.slice(ftile.indexOf('data-client-inn'))) && ftile.includes('>Реестровый<'), ftile.slice(0, 1200));
        const cpA = flat((await page('/clients', ADMIN)).html);
        check('Admin видит ИНН на плитке любого клиента', /data-client-inn[^]*?>7712345678</.test(tileOf(cpA, rl?.id)));
        check('поиск в шапке «Клиентов» — и по ИНН', cp.includes('placeholder="Поиск: компания, ИНН, телефон…"'));
        const ctotal = await marginByMonthFromDb(`l."assignedManagerId"=$1`, [m1]);
        // «Заявки»: итог по всем заявкам менеджера — «по месяцам».
        const op2 = flat((await page('/orders', MGR1o)).html);
        const foot2 = op2.slice(op2.indexOf('data-orders-totals'));
        check(`итог маржи «Заявок» — «по месяцам» (${kopText(ctotal.total).replace(/\u00a0/g, ' ')} ₽)`, new RegExp(`data-orders-total-margin[^>]*>${kopText(ctotal.total)} ₽`).test(foot2), foot2.slice(0, 400));
        // «Аналитика»: строки месяцев и итог.
        const an = flat((await page('/analytics', MGR1o)).html);
        const rowOf = (h, m) => { const i = h.indexOf(`data-month-row="${m}"`); return i < 0 ? '' : h.slice(i, h.indexOf('</tr>', i)); };
        check('«Аналитика»: таблица по месяцам, новые сверху', an.includes('data-monthly-table') && an.indexOf('data-month-row="2026-12"') < an.indexOf('data-month-row="2026-11"') && an.indexOf('data-month-row="2026-09"') < an.indexOf('data-month-row="2026-08"') && an.includes('>Сентябрь 2026<'));
        const okMonths = ['2026-08', '2026-09', '2026-10', '2026-11'].every((m) => {
          const row = rowOf(an, m);
          return new RegExp(`data-month-margin[^>]*>${WANT[m]} ₽`).test(row) && new RegExp(`data-month-count[^>]*>${REG[m].length}<`).test(row);
        });
        check('«Аналитика»: маржа и число заявок авг.–ноя. как в листах реестра', okMonths, ['2026-08', '2026-09', '2026-10', '2026-11'].map((m) => `${m}: ` + rowOf(an, m).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).join(' || '));
        const sep = rowOf(an, '2026-09');
        check('«Аналитика»: оборот и % маржи месяца (сентябрь: 1 080 000 ₽, 8,8 %)', /data-month-turnover[^>]*>1\u00a0080\u00a0000 ₽/.test(sep) && /data-month-percent[^>]*>8,8 %/.test(sep), sep);
        const dec = rowOf(an, '2026-12');
        check('«Аналитика»: декабрь и итог — «по месяцам» по всем заявкам менеджера', new RegExp(`data-month-margin[^>]*>${kopText(ctotal.byMonth.get('2026-12'))} ₽`).test(dec) && new RegExp(`data-total-margin[^>]*>${kopText(ctotal.total)} ₽`).test(an), `${kopText(ctotal.byMonth.get('2026-12'))} ${kopText(ctotal.total)} ${an.slice(an.indexOf('data-monthly-totals'), an.indexOf('data-monthly-totals') + 500)}`);
        check('«Аналитика»: месяц ведёт в «Заявки» за этот месяц', an.includes('href="/orders?month=2026-09"'));
        const sepOrders = flat((await page('/orders?month=2026-09', MGR1o)).html);
        const sepFoot = sepOrders.slice(sepOrders.indexOf('data-orders-totals'));
        check('«Заявки» за сентябрь: 7 заявок, маржа 94 635,25, плашка месяца со сбросом', sepOrders.includes('data-orders-month="2026-09"') && sepOrders.includes('Месяц: Сентябрь 2026') && sepOrders.includes('aria-label="Показать все месяцы"')
          && (sepOrders.match(/data-order-row="/g) ?? []).length === 7 && /data-orders-total-margin[^>]*>94\u00a0635,25 ₽/.test(sepFoot), sepFoot.slice(0, 300));
        const badMonth = await page('/orders?month=2026-13', MGR1o);
        check('некорректный месяц — все заявки без плашки', badMonth.status === 200 && !badMonth.html.includes('data-orders-month='));
        const anAdmin = flat((await page(`/analytics?manager=${m1}`, ADMIN)).html);
        check('Admin: «Аналитика» менеджера — тот же итог, ссылки с ?manager', new RegExp(`data-total-margin[^>]*>${kopText(ctotal.total)} ₽`).test(anAdmin) && anAdmin.includes(`href="/orders?month=2026-09&amp;manager=${m1}"`) && anAdmin.includes('id="manager-filter"'));
        const all = await marginByMonthFromDb('true', []);
        const anAll = flat((await page('/analytics', ADMIN)).html);
        check('Admin: «Аналитика» всех менеджеров — итог «по месяцам»', new RegExp(`data-total-margin[^>]*>${kopText(all.total)} ₽`).test(anAll), kopText(all.total));
        const anM2 = flat((await page('/analytics', MGR2o)).html);
        check('менеджер видит в «Аналитике» только свои заявки', anM2.includes('data-monthly-table') ? !anM2.includes('data-month-row="2026-09"') : anM2.includes('Заявок пока нет'));
        check('поиск в шапке «Аналитики» ищет месяцы', an.includes('Поиск: месяц, год…'));
        for (const o of made) await action('deleteOrder', [o.id], { cookie: MGR1o, path: '/orders' });
        if (rl) await action('deleteLead', [rl.id], { cookie: MGR1o });
        if (regTagId) await action('deleteTag', [regTagId], { cookie: MGR1o, path: '/leads' });
      }
      check('пейджер лида по-прежнему на месте', pp.html.includes('data-lead-pager') && pp.html.includes('aria-label="Соседние лиды"'));
    }
    for (const x of [manual, auto]) await action('deleteOrder', [x.id], { cookie: MGR1o, path: '/orders' });
    const orphan = Number((await db.query(`select count(*) from "OrderStop" where "orderId" = any($1)`, [[manual.id, auto.id]])).rows[0].count);
    check('точки маршрута удаляются вместе с заявкой (0.15.0)', orphan === 0, orphan);
  }

  for (const path of ['/icon.svg', '/favicon.ico', '/apple-icon.png']) {
    const res = await fetch(BASE + path, { redirect: 'manual' });
    check(`значок ${path} доступен без входа`, res.status === 200, res.status);
  }
}


console.log('\n▶ Страница лида');
{
  const MGR1p = (await login('manager1@detroid.ru', 'manager123')).cookie;
  const MGR2p = (await login('manager2@detroid.ru', 'manager123')).cookie;
  // Лид manager1 с комментариями и заявками (из сида).
  const l = (await db.query(`select id, company, phone, "stageId", "assignedManagerId" from "Lead" where company='ООО «ТрансЛогистик»'`)).rows[0];
  const cm = (await db.query('select text from "Comment" where "leadId"=$1 order by "createdAt" limit 1', [l.id])).rows[0];
  let pl = await page('/leads/' + l.id, MGR1p);
  check('страница лида открывается', pl.status === 200, pl.status);
  check('слева — карточка «Клиент · Реквизиты и контакты»', pl.html.includes('>Клиент<') && pl.html.includes('Реквизиты и контакты') && pl.html.includes(l.phone));
  check('справа — чаттер с историей', pl.html.includes('Лог примечания') && pl.html.includes('Запишите внутреннюю запись') && pl.html.includes('data-chatter-tab') && (!cm || pl.html.includes(cm.text.slice(0, 20))));
  check('под информацией — заявки клиента', pl.html.includes('Заявки клиента') && pl.html.includes('Нижний Новгород'));
  check('кнопка «Назад» ведёт на доску', pl.html.includes('href="/leads"'));
  {
    const at = pl.html.indexOf('data-stage-strip');
    const tagStart = pl.html.lastIndexOf('<div', at);
    const tag = pl.html.slice(tagStart, pl.html.indexOf('>', at));
    check('полоса этапов без полосы прокрутки, этапы с data-stage-id (0.15.2)', /no-scrollbar/.test(tag) && /overflow-x-auto/.test(tag) && pl.html.includes('data-stage-id='), tag);
  }
  check('этапы — полосой (v0.11), текущий отмечен', pl.html.includes('data-stage-strip') && pl.html.includes('aria-label="Этап воронки"') && /aria-pressed="true"[^>]*title="Текущий этап: /.test(pl.html));
  pl = await page('/leads/' + l.id + '?from=clients', MGR1p);
  check('из «Клиентов» — «Назад» ведёт в «Клиенты»', pl.html.includes('href="/clients"'));
  pl = await page('/clients/' + l.id, MGR1p);
  check('старый адрес /clients/<id> перенаправляет на страницу лида',
    [307, 308].includes(pl.status) && pl.location?.includes('/leads/' + l.id), `${pl.status} ${pl.location}`);
  pl = await page('/leads/' + l.id, MGR2p);
  check('чужой лид не открывается', pl.html.includes('Нет доступа к карточке клиента') && !pl.html.includes(l.phone) && !pl.html.includes('Лог примечания'));

  let r2 = await action('addComment', [l.id, 'Созвонились, ждём заявку на январь'], { cookie: MGR1p, path: '/leads/' + l.id });
  check('комментарий в чаттер', r2.data?.ok === true && r2.data.item.kind === 'note' && r2.data.item.text === 'Созвонились, ждём заявку на январь', JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, 'чужой'], { cookie: MGR2p, path: '/leads/' + l.id });
  check('чужой менеджер не пишет в чаттер', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, 'x'.repeat(5001)], { cookie: MGR1p, path: '/leads/' + l.id });
  check('слишком длинный комментарий — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));

  const lpr = await stageOf(l.assignedManagerId, 'Вышел на ЛПР');
  const lastPos = Number((await db.query(`select count(*) from "Lead" where "stageId"=$1`, [lpr.id])).rows[0].count);
  r2 = await action('setLeadStage', [l.id, lpr.id], { cookie: MGR1p, path: '/leads/' + l.id });
  const after = (await db.query('select "stageId", position from "Lead" where id=$1', [l.id])).rows[0];
  check('смена этапа со страницы лида (в конец колонки)', r2.data?.ok === true && after.stageId === lpr.id && after.position === lastPos,
    JSON.stringify({ r: r2.data, after, lastPos }));
  const ev = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
  check('смена этапа записана в историю', ev?.changes?.[0]?.field === 'Этап' && ev.changes[0].to === 'Вышел на ЛПР', JSON.stringify(ev));
  r2 = await action('setLeadStage', [l.id, 'HACK'], { cookie: MGR1p, path: '/leads/' + l.id });
  check('неизвестный этап — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('setLeadStage', [l.id, lpr.id], { cookie: MGR2p, path: '/leads/' + l.id });
  check('чужой менеджер не меняет этап', r2.data?.ok === false, JSON.stringify(r2.data));
  const foreignStage = (await db.query(`select s.id from "Stage" s join "User" u on u.id=s."ownerId" where u.email='manager2@detroid.ru' limit 1`)).rows[0];
  r2 = await action('setLeadStage', [l.id, foreignStage.id], { cookie: MGR1p, path: '/leads/' + l.id });
  check('этап другого менеджера — ошибка', r2.data?.ok === false && r2.data.error === 'Некорректный этап', JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('на странице новый комментарий', pl.html.includes('Созвонились, ждём заявку на январь'));
  await action('setLeadStage', [l.id, l.stageId], { cookie: MGR1p, path: '/leads/' + l.id });

  console.log('\n▶ Чаттер: история изменений и файлы');
  const full = (await db.query('select * from "Lead" where id=$1', [l.id])).rows[0];
  // Редактирование по месту: передаётся только изменённое поле.
  const evBefore = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count);
  r2 = await action('updateLead', [{ id: l.id, phone: '+7 999 111-22-33', nextCallDate: '2027-01-10' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('правка полей клиента сохранена, но в историю не пишется (0.12.2)', r2.data?.ok === true && r2.data.lead.nextCallDate === '2027-01-10'
    && r2.data.lead.phone === '+7 999 111-22-33'
    && Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count) === evBefore, JSON.stringify(r2.data?.lead?.phone));
  const evCount = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count);
  r2 = await action('updateLead', [{ id: l.id, phone: '+7 999 111-22-33' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('сохранение без изменений не пишет историю', r2.data?.ok === true && Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count) === evCount);
  r2 = await action('updateLead', [{ id: l.id, contactName: 'Новый Контакт' }], { cookie: MGR1p, path: '/leads/' + l.id });
  const afterOne = (await db.query('select "contactName", phone, to_char("nextCallDate", \'YYYY-MM-DD\') d, company from "Lead" where id=$1', [l.id])).rows[0];
  check('изменение одного поля не трогает остальные', r2.data?.ok === true && afterOne.contactName === 'Новый Контакт'
    && afterOne.phone === '+7 999 111-22-33' && afterOne.d === '2027-01-10' && afterOne.company === full.company, JSON.stringify(afterOne));
  r2 = await action('updateLead', [{ id: l.id, company: '   ' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('пустая «Компания» — ошибка', r2.data?.ok === false && String(r2.data.error).includes('компании'), JSON.stringify(r2.data));
  r2 = await action('updateLead', [{ id: l.id, phone: '' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('пустой телефон — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('updateLead', [{ id: l.id, contactName: 'Чужой' }], { cookie: MGR2p, path: '/leads/' + l.id });
  check('чужой менеджер не редактирует лида', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('updateLead', [{ id: l.id, nextCallDate: '2027-02-30' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('некорректная дата звонка — ошибка', r2.data?.ok === false && String(r2.data.error).includes('Дата следующего звонка'), JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('«Дата следующего звонка» на странице лида', pl.html.includes('>Дата следующего звонка<') && !pl.html.includes('>Дата звонка<') && /type="date"[^>]*value="2027-01-10"/.test(pl.html));
  {
    const f0 = pl.html.indexOf('lead-chatter-feed');
    const feedHtml = pl.html.slice(f0, pl.html.indexOf('<script', f0));
    check('правки полей клиента в чаттере не видны (0.12.2)', pl.html.includes('data-kind="event"') && !feedHtml.includes('(Телефон)') && !feedHtml.includes('+7 999 111-22-33'));
  }
  check('разделитель по дням', /\d{1,2} [а-я]+ \d{4} г\./.test(pl.html));
  {
    const i0 = pl.html.indexOf('data-lead-info');
    const info = i0 >= 0 ? pl.html.slice(i0, pl.html.indexOf('Заявки клиента', i0)) : '';
    const rows = [...info.matchAll(/data-row="([^"]+)"/g)].map((m) => m[1]);
    check('карточка «Клиент»: строки по порядку, как в макете (0.12.1)',
      rows.join('|') === 'Компания|ИНН|Контакт|Телефон|E-mail|Приоритет|Теги|Продавец|Оператор ЭДО|Бухгалтер|Дата следующего звонка', rows.join('|'));
    {
      const acts = pl.html.slice(pl.html.indexOf('data-lead-actions'), pl.html.indexOf('data-lead-menu'));
      check('в шапке «Позвонить» убрана, вместо неё «Письмо» (0.12.3)', !acts.includes('Позвонить') && !acts.includes('href="tel:') && acts.includes('data-mail') && acts.includes('Письмо'), acts.length);
    }
    check('в блоке нет Тип груза / Сумма / Маршрут / Бюджет / Создан / Изменён',
      info.length > 0 && !['Тип груза', 'Сумма сделки', 'Маршрут', 'Бюджет', '>Создан<', 'Изменён', 'Компания / ФИО'].some((x) => info.includes(x)));
    check('поля карточки — сразу поля ввода (0.12.1)', /<input[^>]*aria-label="Компания"[^>]*value="/.test(info) && /<input[^>]*aria-label="Телефон"/.test(info)
      && /<select[^>]*aria-label="Оператор ЭДО"/.test(info) && /<input[^>]*aria-label="Бухгалтер"/.test(info));
    check('реквизиты из сида на странице', /aria-label="ИНН"[^>]*value="7701234567"/.test(info) && info.includes('value="info@translogistic.ru"')
      && info.includes('value="Смирнова О. П."') && /<option value="kontur" selected="">Контур.Диадок/.test(info), info.match(/aria-label="ИНН"[^>]*/)?.[0]);
    {
      const sel = info.match(/<select[^>]*aria-label="Продавец"[^]*?<\/select>/)?.[0] ?? '';
      check('у менеджера «Продавец» — выпадающий список всех менеджеров (0.12.2)', sel.includes('Петров') || (sel.match(/<option/g) || []).length >= 2, sel.slice(0, 200));
    }
    check('«Ответственный» убран из шапки', !pl.html.includes('Ответственный: '));
    check('звёзды приоритета — в карточке «Клиент»', info.includes('data-lead-priority') && info.includes('aria-label="Приоритет: Высокий приоритет"'));
    check('кнопки «Изменить» (форма) больше нет', !pl.html.includes('>Изменить<'));
    {
      // 0.12.2: звёзды как в макете — залитые «★», без иконок lucide.
      const st = info.slice(info.indexOf('data-lead-priority'));
      const stars = st.slice(0, st.indexOf('</div>'));
      check('звёзды как в макете: «★», класс stars / is-on (0.12.2)', /class="stars[ "]/.test(stars) && (stars.match(/stars__star is-on/g) || []).length === 3
        && (stars.match(/★/g) || []).length === 3 && !stars.includes('lucide-star'), stars.slice(0, 300));
      // 0.12.2: «Заявки клиента» — только таблица.
      const ord = pl.html.slice(pl.html.indexOf('Заявки клиента'));
      check('«Заявки клиента»: без поиска, «Новая заявка» и фильтров статусов (0.12.2)', ord.length > 0 && !ord.includes('aria-label="Поиск заявок"')
        && !ord.includes('Новая заявка') && !ord.includes('>В работе<span') && !pl.html.includes('Поиск: №, клиент'), '');
      check('«Создать заявку» у полосы этапов осталась', pl.html.includes('Создать заявку'));
      // 0.12.2: корзина у каждой записи чаттера.
      const feedIds = (pl.html.match(/data-feed-id=/g) || []).length;
      const bins = (pl.html.match(/aria-label="Удалить запись"/g) || []).length;
      check('корзина у каждой записи чаттера (0.12.2)', feedIds > 0 && bins === feedIds, `${bins}/${feedIds}`);
    }
    {
      // 0.12.2: старые записи о правках полей клиента скрыты; в смешанной — видно только «Этап».
      await db.query(`insert into "LeadEvent"(id, "leadId", "authorId", changes, "createdAt") values
        ('zoldev1', $1, $2, '[{"field":"Телефон","from":"+7 000","to":"+7 111 СКРЫТО"}]', now()),
        ('zoldev2', $1, $2, '[{"field":"Приоритет","from":"★☆☆","to":"★★☆"},{"field":"Этап","from":"СтарыйЭтапX","to":"НовыйЭтапY"}]', now()),
        ('zoldev3', $1, $2, '[{"field":"Тип груза","from":"а","to":"ЛегасиСкрыто"}]', now())`, [l.id, l.assignedManagerId]);
      const ph = await page('/leads/' + l.id, MGR1p);
      check('старые правки полей клиента в ленте скрыты, в базе остались', !ph.html.includes('data-feed-id="zoldev1"') && !ph.html.includes('+7 111 СКРЫТО')
        && !ph.html.includes('data-feed-id="zoldev3"') && !ph.html.includes('ЛегасиСкрыто')
        && Number((await db.query(`select count(*) from "LeadEvent" where id in ('zoldev1','zoldev3')`)).rows[0].count) === 2);
      const mixed = ph.html.slice(ph.html.indexOf('data-feed-id="zoldev2"'), ph.html.indexOf('</article>', ph.html.indexOf('data-feed-id="zoldev2"')));
      check('смешанная запись: этап виден, приоритет скрыт', mixed.includes('НовыйЭтапY') && !mixed.includes('Приоритет'), mixed.slice(0, 200));
      await db.query(`delete from "LeadEvent" where id like 'zoldev%'`);
    }
  }
  // вернуть исходные данные
  await action('updateLead', [{ id: l.id, phone: full.phone, contactName: full.contactName, nextCallDate: null }], { cookie: MGR1p, path: '/leads/' + l.id });

  console.log('\n▶ Реквизиты лида (0.12.1)');
  {
    const P = { cookie: MGR1p, path: '/leads/' + l.id };
    const lastEv = async () => (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
    let q = await action('updateLead', [{ id: l.id, inn: '12345' }], P);
    check('ИНН не 10/12 цифр — ошибка', q.data?.ok === false && String(q.data.error).includes('ИНН'), JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: '77012345ab' }], P);
    check('ИНН с буквами — ошибка', q.data?.ok === false, JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: ' 7701 234 568 ' }], P);
    let ev = await lastEv();
    check('ИНН сохранён (пробелы убраны), в историю не пишется', q.data?.ok === true && q.data.lead.inn === '7701234568' && !q.data.warning
      && !(ev?.changes ?? []).some((c) => c.field === 'ИНН'), JSON.stringify({ d: q.data?.lead?.inn, ev }));
    q = await action('updateLead', [{ id: l.id, inn: '7812345678' }], P);
    check('дубль ИНН — нельзя (0.19.0): ошибка с названием и менеджером', q.data?.ok === false && String(q.data.error).includes('ИНН 7812345678 уже есть в CRM: «ООО «ФудМаркет»» — менеджер ')
      && String(q.data.error).endsWith('Второй лид с этим ИНН создать нельзя'), JSON.stringify(q.data));
    check('…ИНН в базе прежний', (await db.query('select inn from "Lead" where id=$1', [l.id])).rows[0]?.inn === '7701234568');
    q = await action('updateLead', [{ id: l.id, email: 'не почта' }], P);
    check('некорректный e-mail — ошибка', q.data?.ok === false && String(q.data.error).includes('e-mail'), JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, email: ' Boss@TransLogistic.RU ' }], P);
    check('e-mail сохранён в нижнем регистре', q.data?.ok === true && q.data.lead.email === 'boss@translogistic.ru', JSON.stringify(q.data?.lead?.email));
    q = await action('updateLead', [{ id: l.id, edoOperator: 'hack' }], P);
    check('неизвестный оператор ЭДО — ошибка', q.data?.ok === false, JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, edoOperator: 'sbis' }], P);
    ev = await lastEv();
    check('оператор ЭДО сохранён, в историю не пишется', q.data?.ok === true && q.data.lead.edoOperator === 'sbis' && !(ev?.changes ?? []).some((c) => c.field === 'Оператор ЭДО'), JSON.stringify(ev));
    q = await action('updateLead', [{ id: l.id, accountant: '  Иванова   А. А. ' }], P);
    check('бухгалтер сохранён (лишние пробелы убраны)', q.data?.ok === true && q.data.lead.accountant === 'Иванова А. А.', JSON.stringify(q.data?.lead?.accountant));
    q = await action('updateLead', [{ id: l.id, accountant: 'x'.repeat(121) }], P);
    check('слишком длинный бухгалтер — ошибка', q.data?.ok === false, JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: '', email: null, edoOperator: '', accountant: '' }], P);
    check('реквизиты можно очистить', q.data?.ok === true && q.data.lead.inn === null && q.data.lead.email === null && q.data.lead.edoOperator === null && q.data.lead.accountant === null, JSON.stringify(q.data?.lead));
    q = await action('updateLead', [{ id: l.id, inn: '7701234567' }], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не меняет реквизиты', q.data?.ok === false, JSON.stringify(q.data));
    const pa = await page('/leads/' + l.id, ADMIN);
    check('у админа «Продавец» — выпадающий список', /<select[^>]*aria-label="Продавец"/.test(pa.html));
    await action('updateLead', [{ id: l.id, inn: '7701234567', email: 'info@translogistic.ru', edoOperator: 'kontur', accountant: 'Смирнова О. П.' }], P);
    const pb = await page('/leads/' + l.id, MGR1p);
    check('подсказки «Бухгалтер» — из лидов менеджера', /<datalist id="lead-accountant-list"><option value="Смирнова О. П."/.test(pb.html) && !pb.html.includes('Козлова Е. В.'));
  }

  console.log('\n▶ Пересечения карточек (0.19.0)');
  {
    const P = { cookie: MGR1p, path: '/leads/' + l.id };
    const food = (await db.query(`select l.id, l.phone, u.name as mgr, u.id as "mgrId", s.name as stage from "Lead" l join "User" u on u.id=l."assignedManagerId" join "Stage" s on s.id=l."stageId" where l.inn='7812345678'`)).rows;
    const me = (await db.query(`select l.phone, l."contactName", u.name as mgr, u.id as "mgrId" from "Lead" l join "User" u on u.id=l."assignedManagerId" where l.id=$1`, [l.id])).rows[0];
    check('в сиде ИНН ФудМаркета один, ТрансЛогистик — у manager1', food.length === 1 && me?.mgr && me.phone, JSON.stringify({ food, me }));
    const f = food[0];
    let q = await action('updateLead', [{ id: l.id, inn: '7812345678' }], { cookie: ADMIN, path: '/leads/' + l.id });
    check('дубль ИНН нельзя и Admin', q.data?.ok === false && String(q.data.error).includes('«ООО «ФудМаркет»»'), JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: '7701234567', contactName: 'Пересечение' }], P);
    check('свой ИНН (без изменения) и другие поля сохраняются', q.data?.ok === true && q.data.lead.inn === '7701234567' && q.data.lead.contactName === 'Пересечение', JSON.stringify(q.data));
    q = await action('createLead', [{ company: 'ООО «Дубль»', phone: '+7 900 000-11-22', inn: ' 7701 234 567 ' }], { cookie: MGR1p });
    check('создать лида с занятым ИНН нельзя (свой лид)', q.data?.ok === false && String(q.data.error).includes('«ООО «ТрансЛогистик»»'), JSON.stringify(q.data));
    q = await action('createLead', [{ company: 'ООО «Дубль»', phone: '+7 900 000-11-22', inn: '7812345678', assignedManagerId: me.mgrId }], { cookie: ADMIN });
    check('создать лида с занятым ИНН нельзя и Admin', q.data?.ok === false && String(q.data.error).includes('«ООО «ФудМаркет»»'), JSON.stringify(q.data));
    check('…лид «ООО «Дубль»» не создан', (await db.query(`select count(*)::int as n from "Lead" where company='ООО «Дубль»'`)).rows[0].n === 0);

    const ov = async (input, exceptId, cookie = MGR1p) => (await action('checkLeadOverlap', [input, exceptId ?? null], { cookie, path: '/leads' })).data;
    let o = await ov({ inn: '7812345678' });
    const fo = o?.overlaps?.[0];
    check('проверка ИНН: компания, менеджер, этап (как в «Клиентах»)', o?.ok === true && o.overlaps.length === 1 && fo.field === 'inn' && fo.leadId === f.id && fo.company === 'ООО «ФудМаркет»'
      && fo.managerName === f.mgr && fo.stageName === f.stage && fo.own === (f.mgrId === me.mgrId), JSON.stringify(o));
    check('…лишнего не отдаёт (ни телефона, ни e-mail)', fo && Object.keys(fo).sort().join(',') === 'canOpen,company,field,lastOrderAt,leadId,managerName,own,refusalReason,stageName' && fo.refusalReason === null, JSON.stringify(fo));
    o = await ov({ inn: '7701234567' });
    check('свой лид: own и «Открыть»', o?.overlaps?.length === 1 && o.overlaps[0].own === true && o.overlaps[0].canOpen === true && o.overlaps[0].leadId === l.id, JSON.stringify(o));
    o = await ov({ inn: '7701234567' }, null, MGR2p);
    check('чужой лид: менеджер виден, открыть нельзя', o?.overlaps?.length === 1 && o.overlaps[0].own === false && o.overlaps[0].canOpen === false && o.overlaps[0].managerName === me.mgr, JSON.stringify(o));
    o = await ov({ inn: '7701234567' }, null, ADMIN);
    check('Admin может открыть любой', o?.overlaps?.[0]?.canOpen === true && o.overlaps[0].own === false, JSON.stringify(o));
    o = await ov({ inn: '7701234567' }, l.id);
    check('на странице лида сам лид не считается', o?.ok === true && o.overlaps.length === 0, JSON.stringify(o));
    o = await ov({ inn: '77012' });
    check('неполный ИНН не проверяется', o?.ok === true && o.overlaps.length === 0, JSON.stringify(o));
    const last10 = me.phone.replace(/\D/g, '').slice(-10);
    o = await ov({ phone: `8 (${last10.slice(0, 3)}) ${last10.slice(3)}` });
    check('телефон — по последним 10 цифрам (8… = +7…)', o?.overlaps?.some((x) => x.field === 'phone' && x.leadId === l.id), JSON.stringify(o));
    o = await ov({ email: ' INFO@TransLogistic.RU ' });
    check('e-mail — без регистра', o?.overlaps?.length === 1 && o.overlaps[0].field === 'email' && o.overlaps[0].leadId === l.id, JSON.stringify(o));
    o = await ov({ inn: '7812345678', phone: f.phone, email: 'zakaz@foodmarket.ru' });
    check('три совпадения — три строки', ['inn', 'phone', 'email'].every((k) => o?.overlaps?.some((x) => x.field === k && x.leadId === f.id)), JSON.stringify(o));
    o = (await action('checkLeadOverlap', [{ inn: '7812345678' }, null], { path: '/leads' })).data;
    check('без входа — ничего', !o?.ok && !o?.overlaps, JSON.stringify(o));

    q = await action('createLead', [{ company: 'ООО «Тот же номер»', phone: me.phone, email: 'INFO@translogistic.ru' }], { cookie: MGR2p });
    check('телефон и e-mail совпали — только предупреждение, лид создан', q.data?.ok === true && q.data.lead.email === 'info@translogistic.ru', JSON.stringify(q.data));
    const twin = q.data?.lead?.id;
    if (twin) {
      // Дубли ИНН, заведённые до 0.19.0, правке других полей не мешают.
      await db.query(`update "Lead" set inn='7812345678' where id=$1`, [twin]);
      q = await action('updateLead', [{ id: twin, contactName: 'Старый дубль', inn: '7812345678' }], { cookie: MGR2p, path: '/leads/' + twin });
      check('старый дубль ИНН: остальные поля сохраняются', q.data?.ok === true && q.data.lead.contactName === 'Старый дубль', JSON.stringify(q.data));
      q = await action('updateLead', [{ id: twin, inn: '7701234567' }], { cookie: MGR2p, path: '/leads/' + twin });
      check('…а сменить на другой занятый ИНН нельзя', q.data?.ok === false && String(q.data.error).includes('«ООО «ТрансЛогистик»»'), JSON.stringify(q.data));
      await action('deleteLead', [twin], { cookie: ADMIN });
    }
    await action('updateLead', [{ id: l.id, contactName: me.contactName ?? null }], P);
  }

  console.log('\n▶ Раскладка страницы лида (0.12.1)');
  {
    const pc = await page('/leads/' + l.id, MGR1p);
    const iL = pc.html.indexOf('class="lead-layout"'), iM = pc.html.indexOf('lead-main'), iS = pc.html.indexOf('lead-stagebar'), iC = pc.html.search(/lead-chatter["\s]/);
    check('две колонки: слева этапы и карточка, справа чаттер', pc.html.includes('lead-page') && iL > 0 && iL < iM && iM < iS && iS < pc.html.indexOf('data-lead-card') && pc.html.indexOf('data-lead-card') < iC, JSON.stringify({ iL, iM, iS, iC }));
    check('кнопка «Лог» — внутри поля записи', /data-chatter-send[^>]*>[^]*?Лог<\/button>/.test(pc.html) && pc.html.indexOf('data-chatter-send') < pc.html.indexOf('lead-chatter-feed'));
    const css = (await Promise.all([...pc.html.matchAll(/href="(\/_next\/static\/css\/[^"]+)"/g)].map(async (m) => (await fetch(BASE + m[1])).text()))).join('');
    check('CSS: колонки со своей прокруткой, чаттер отделён линией', /\.lead-main\{[^}]*overflow-y:auto/.test(css) && /\.lead-page \.lead-chatter\{[^}]*border-width:0 0 0 1px/.test(css)
      && /min-height:640px/.test(css), css.length);
  }

  console.log('\n▶ Шапка страницы лида (0.12)');
  {
    pl = await page('/leads/' + l.id, MGR1p);
    const sub = pl.html.slice(pl.html.indexOf('data-lead-subtitle'), pl.html.indexOf('data-lead-actions'));
    const subEl = sub.slice(0, sub.indexOf('</div>'));
    const subText = subEl.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '').replace(/^[^>]*>/, '');
    check('под названием — только ИНН моноширинным (0.12.2)', /^ИНН \d{10,12}$/.test(subText) && /class="[^"]*font-mono[^"]*"[^>]*data-lead-subtitle/.test(pl.html)
      && !subEl.includes('+7') && !subEl.includes('Новый Контакт'), subText.slice(0, 120));
    {
      // 0.12.3: «Письмо» — Яндекс Почта с адресом клиента; без e-mail — неактивна.
      const em = (await db.query('select email from "Lead" where id=$1', [l.id])).rows[0].email;
      const a = pl.html.match(/<a[^>]*data-mail[^>]*>/)?.[0] ?? '';
      check('«Письмо» открывает Яндекс Почту с e-mail клиента в новой вкладке', !!em && a.includes(`href="https://mail.yandex.ru/compose?to=${encodeURIComponent(em)}"`)
        && a.includes('target="_blank"') && a.includes('noopener'), a);
      const noMail = (await db.query('select id from "Lead" where "assignedManagerId"=$1 and email is null limit 1', [l.assignedManagerId])).rows[0];
      const pn = await page('/leads/' + noMail.id, MGR1p);
      const b = pn.html.match(/<button[^>]*data-mail[^>]*>/)?.[0] ?? '';
      check('без e-mail «Письмо» неактивна с подсказкой', b.includes('disabled') && b.includes('Укажите E-mail клиента') && !pn.html.includes('mail.yandex.ru'), b);
      // 0.12.3: строки раздела («Продажи › Лиды») в шапке нет — ни на одной странице.
      let crumbs = 0;
      for (const path of ['/leads', '/leads/' + l.id, '/orders', '/clients', '/profile']) {
        const h = (await page(path, MGR1p)).html;
        const head = h.slice(h.indexOf('<header'), h.indexOf('</header>'));
        if (head.includes('Продажи') || head.includes('Аккаунт') || /font-semibold">(Лиды|Заявки|Клиенты|Профиль)</.test(head)) crumbs++;
      }
      check('в шапке нет «Продажи › Лиды» (0.12.3)', crumbs === 0, crumbs);
    }
    check('«Сохранено» не висит без сохранения (0.14.2)', !pl.html.includes('data-save-state') && !pl.html.replace(/<script[\s\S]*?<\/script>/g, '').includes('Сохранено'));
    check('меню «⋯» вместо кнопки «Удалить»', pl.html.includes('data-lead-menu') && pl.html.includes('aria-label="Действия"') && !/<button[^>]*>(<svg[^]*?<\/svg>)?Удалить<\/button>/.test(pl.html));
    check('«Создать заявку» у полосы этапов', pl.html.indexOf('data-create-order') > 0 && pl.html.indexOf('data-create-order') < pl.html.indexOf('data-stage-strip'));
    // Пейджер: вся доска менеджера, колонки по порядку этапов, внутри — по позиции.
    const board = (await db.query(`select l.id from "Lead" l join "Stage" s on s.id=l."stageId" where l."assignedManagerId"=$1 order by s.position, l.position, l.id`, [l.assignedManagerId])).rows.map((x) => x.id);
    const idx = board.indexOf(l.id);
    check(`пейджер «${idx + 1} из ${board.length}»`, pl.html.includes('data-lead-pager') && pl.html.includes(`${idx + 1}<!-- --> из <!-- -->${board.length}`), idx);
    const prevOk = idx > 0 ? pl.html.includes(`href="/leads/${board[idx - 1]}" `) || pl.html.includes(`href="/leads/${board[idx - 1]}"`) : !pl.html.includes('data-pager="prev"');
    const nextOk = idx < board.length - 1 ? pl.html.includes(`href="/leads/${board[idx + 1]}"`) : !pl.html.includes('data-pager="next"');
    check('пейджер: ссылки на соседние лиды доски', prevOk && nextOk, JSON.stringify({ idx, n: board.length }));
    const last = await page('/leads/' + board[board.length - 1] + '?from=clients', MGR1p);
    check('на последнем лиде «›» неактивна, ссылки сохраняют ?from', !last.html.includes('data-pager="next"') && last.html.includes(`href="/leads/${board[board.length - 2]}?from=clients"`));
  }

  console.log('\n▶ Теги лидов (0.12)');
  {
    const tagOf = async (owner, name) => (await db.query('select id, name, color, "ownerId" from "Tag" where "ownerId"=$1 and name=$2', [owner, name])).rows[0];
    const tagsOfLead = async (id) => (await db.query('select t.name, t."ownerId" from "LeadTag" lt join "Tag" t on t.id=lt."tagId" where lt."leadId"=$1 order by lt."createdAt", t.name', [id])).rows;
    const lastEvent = async (id) => (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [id])).rows[0];
    const evCnt = async (id) => Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [id])).rows[0].count);
    check('сид: у каждого менеджера свои 5 тегов', Number((await db.query('select count(*) from "Tag" where "ownerId"=$1', [l.assignedManagerId])).rows[0].count) === 5
      && Number((await db.query(`select count(*) from "Tag" t join "User" u on u.id=t."ownerId" where u.email='manager2@detroid.ru'`)).rows[0].count) === 5);
    const bp = await page('/leads', MGR1p);
    check('на карточке доски — теги вместо пилюли ответственного', bp.html.includes('data-card-tags') && bp.html.includes('data-tag="Постоянный"') && bp.html.includes('data-tag="Опт"')
      && !bp.html.includes('bg-primary-soft px-2 text-[0.6875rem] font-semibold text-primary-ink'));
    pl = await page('/leads/' + l.id, MGR1p);
    check('теги на странице лида', pl.html.includes('data-tags-field') && pl.html.includes('data-tag="Постоянный"') && pl.html.includes('Убрать тег «Опт»'));

    const urgent = await tagOf(l.assignedManagerId, 'Срочно');
    let n0 = await evCnt(l.id);
    let t = await action('toggleLeadTag', [l.id, urgent.id, true], { cookie: MGR1p, path: '/leads/' + l.id });
    check('поставить тег', t.data?.ok === true && t.data.tags.map((x) => x.name).join() === 'Постоянный,Опт,Срочно', JSON.stringify(t.data));
    let ev = await lastEvent(l.id);
    check('тег в историю не пишется (0.12.2)', (await evCnt(l.id)) === n0 && !(ev?.changes ?? []).some((c) => c.field === 'Теги'), JSON.stringify(ev));
    n0 = await evCnt(l.id);
    t = await action('toggleLeadTag', [l.id, urgent.id, true], { cookie: MGR1p, path: '/leads/' + l.id });
    check('повторно — без дубля и без записи', t.data?.ok === true && t.data.tags.length === 3 && (await evCnt(l.id)) === n0, JSON.stringify(t.data));
    t = await action('toggleLeadTag', [l.id, urgent.id, false], { cookie: MGR1p, path: '/leads/' + l.id });
    check('снять тег', t.data?.ok === true && t.data.tags.map((x) => x.name).join() === 'Постоянный,Опт', JSON.stringify(t.data));
    const foreignTag = (await db.query(`select t.id from "Tag" t join "User" u on u.id=t."ownerId" where u.email='manager2@detroid.ru' limit 1`)).rows[0];
    t = await action('toggleLeadTag', [l.id, foreignTag.id, true], { cookie: MGR1p, path: '/leads/' + l.id });
    check('тег другого менеджера поставить нельзя', t.data?.ok === false, JSON.stringify(t.data));
    t = await action('toggleLeadTag', [l.id, urgent.id, true], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не меняет теги', t.data?.ok === false && (await tagsOfLead(l.id)).length === 2, JSON.stringify(t.data));

    t = await action('createLeadTag', [{ leadId: l.id, name: '  Новый   тег ', color: 'teal' }], { cookie: MGR1p, path: '/leads/' + l.id });
    const created = await tagOf(l.assignedManagerId, 'Новый тег');
    check('создать тег (в набор менеджера и сразу на лид)', t.data?.ok === true && t.data.tag.name === 'Новый тег' && created?.color === 'teal'
      && t.data.tags.some((x) => x.name === 'Новый тег'), JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'новый ТЕГ' }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('дубль названия (без учёта регистра) — ошибка', t.data?.ok === false && String(t.data.error).includes('уже есть'), JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: '   ' }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('пустое название — ошибка', t.data?.ok === false, JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'x'.repeat(31) }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('длинное название — ошибка', t.data?.ok === false, JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'Чужой тег' }], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не создаёт тег на лиде', t.data?.ok === false && !(await tagOf(l.assignedManagerId, 'Чужой тег')), JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'От админа', color: 'HACK' }], { cookie: ADMIN, path: '/leads/' + l.id });
    const byAdmin = await tagOf(l.assignedManagerId, 'От админа');
    check('тег от админа — в наборе менеджера лида, неизвестный цвет → серый', t.data?.ok === true && byAdmin?.color === 'slate', JSON.stringify(t.data));

    t = await action('deleteTag', [byAdmin.id], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не удаляет тег', t.data?.ok === false && !!(await tagOf(l.assignedManagerId, 'От админа')), JSON.stringify(t.data));
    t = await action('deleteTag', [byAdmin.id], { cookie: MGR1p, path: '/leads/' + l.id });
    check('удалить тег из набора — снимается с лида', t.data?.ok === true && !(await tagOf(l.assignedManagerId, 'От админа'))
      && !(await tagsOfLead(l.id)).some((x) => x.name === 'От админа'), JSON.stringify(t.data));

    // Передача лида: теги переходят в набор нового менеджера.
    const before = (await tagsOfLead(l.id)).map((x) => x.name);
    t = await action('updateLead', [{ id: l.id, assignedManagerId: m2 }], { cookie: ADMIN, path: '/leads/' + l.id });
    const moved = await tagsOfLead(l.id);
    const m2Const = await tagOf(m2, 'Постоянный');
    const m2New = await tagOf(m2, 'Новый тег');
    check('передача лида: теги в наборе нового менеджера', t.data?.ok === true && moved.length === before.length && moved.every((x) => x.ownerId === m2)
      && moved.map((x) => x.name).sort().join() === before.slice().sort().join(), JSON.stringify({ before, moved }));
    check('передача: тег с тем же названием взят у нового, недостающий создан с тем же цветом', !!m2Const && m2New?.color === 'teal'
      && Number((await db.query('select count(*) from "Tag" where "ownerId"=$1 and name=$2', [m2, 'Постоянный'])).rows[0].count) === 1);
    check('теги на карточке после передачи (DTO)', t.data?.lead?.tags?.length === before.length && t.data.lead.tags.every((x) => moved.some((y) => y.name === x.name)), JSON.stringify(t.data?.lead?.tags));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: l.assignedManagerId }], { cookie: ADMIN, path: '/leads/' + l.id });
    const back = await tagsOfLead(l.id);
    check('обратная передача — теги снова из набора первого менеджера', t.data?.ok === true && back.every((x) => x.ownerId === l.assignedManagerId) && back.length === before.length, JSON.stringify(back));

    // 0.12.2: менеджер сам передаёт свой лид другому менеджеру.
    console.log('\n▶ Передача лида менеджером (0.12.2)');
    const ownerOf = async () => (await db.query('select l."assignedManagerId" m, s."ownerId" so from "Lead" l join "Stage" s on s.id=l."stageId" where l.id=$1', [l.id])).rows[0];
    t = await action('updateLead', [{ id: l.id, assignedManagerId: m2 }], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не передаёт лид', t.data?.ok === false && (await ownerOf()).m === l.assignedManagerId, JSON.stringify(t.data));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: 'нет-такого' }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('передача несуществующему менеджеру — ошибка', t.data?.ok === false && (await ownerOf()).m === l.assignedManagerId, JSON.stringify(t.data));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: m2 }], { cookie: MGR1p, path: '/leads/' + l.id });
    let own = await ownerOf();
    check('менеджер передаёт свой лид — этап и теги у нового', t.data?.ok === true && own.m === m2 && own.so === m2
      && (await tagsOfLead(l.id)).every((x) => x.ownerId === m2), JSON.stringify({ own, d: t.data?.ok, e: t.data?.error }));
    const evTr = await lastEvent(l.id);
    check('передача — запись «Ответственный» в истории', (evTr?.changes ?? []).some((c) => c.field === 'Ответственный'), JSON.stringify(evTr));
    let ptr = await page('/leads/' + l.id, MGR1p);
    check('после передачи бывший менеджер лид не открывает', !ptr.html.includes('data-lead-info'));
    ptr = await page('/leads/' + l.id, MGR2p);
    check('новый менеджер видит лид и запись о передаче', ptr.html.includes('data-lead-info') && ptr.html.slice(ptr.html.indexOf('lead-chatter-feed')).includes('Ответственный'));
    ptr = await page('/leads?transferred=' + encodeURIComponent(full.company) + '&to=' + encodeURIComponent('Петров'), MGR1p);
    check('доска: уведомление «Лид передан»', ptr.html.includes('data-transfer-notice') && ptr.html.includes('Лид передан'));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: l.assignedManagerId }], { cookie: MGR2p, path: '/leads/' + l.id });
    own = await ownerOf();
    check('новый владелец передаёт лид обратно', t.data?.ok === true && own.m === l.assignedManagerId && own.so === l.assignedManagerId, JSON.stringify(t.data?.error));
    // вернуть как было: позицию и этап лида, лишние теги
    await db.query('delete from "Tag" where name=$1', ['Новый тег']);
    await action('setLeadStage', [l.id, full.stageId], { cookie: MGR1p, path: '/leads/' + l.id });
    await db.query('update "Lead" set position=$2 where id=$1', [l.id, full.position]);
    check('после очистки — исходные теги лида', (await tagsOfLead(l.id)).map((x) => x.name).sort().join() === 'Опт,Постоянный');
  }

  // Перетаскивание на доске в другую колонку → запись «Этап».
  const waiting = await stageOf(m1, 'Уехали, ждем заявку');
  const novyi = await stageOf(m1, 'Новый');
  const target = full.stageId === waiting.id ? novyi : waiting;
  const srcIds = (await db.query('select id from "Lead" where "stageId"=$1 and id<>$2 order by position', [full.stageId, l.id])).rows.map((x) => x.id);
  const dstIds = (await db.query('select id from "Lead" where "stageId"=$1 order by position', [target.id])).rows.map((x) => x.id);
  r2 = await action('reorderLeads', [[{ stageId: full.stageId, ids: srcIds }, { stageId: target.id, ids: [l.id, ...dstIds] }]], { cookie: MGR1p });
  const ev3 = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
  const ev3count = Number((await db.query(`select count(*) from "LeadEvent" where "leadId" = any($1) and "createdAt" > now() - interval '5 seconds'`, [dstIds.length ? dstIds : ['-']])).rows[0].count);
  check('перетаскивание в другую колонку → запись «Этап»', r2.data?.ok === true && ev3?.changes?.[0]?.field === 'Этап' && ev3.changes[0].to === target.name, JSON.stringify(ev3));
  check('перестановка внутри колонки историю не пишет', ev3count === 0, ev3count);
  r2 = await action('reorderLeads', [[{ stageId: foreignStage.id, ids: [l.id] }]], { cookie: MGR1p });
  check('нельзя перетащить в этап другого менеджера', r2.data?.ok === false, JSON.stringify(r2.data));
  await action('reorderLeads', [[{ stageId: target.id, ids: dstIds }, { stageId: full.stageId, ids: [...srcIds.slice(0, full.position), l.id, ...srcIds.slice(full.position)] }]], { cookie: MGR1p });
  check('лид вернулся в исходный этап', (await db.query('select "stageId" from "Lead" where id=$1', [l.id])).rows[0].stageId === full.stageId);

  // Общая доска администратора: колонка = название этапа.
  const ADMd = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  const ag = (await db.query(`select id, "stageId", "assignedManagerId" from "Lead" where company='ЗАО «АгроТрейд»'`)).rows[0];
  const agPot = await stageOf(ag.assignedManagerId, 'Потенциальный');
  r2 = await action('reorderLeads', [[{ stageName: 'Потенциальный', ids: [ag.id] }]], { cookie: ADMd });
  check('админ на общей доске двигает по названию этапа', r2.data?.ok === true
    && (await db.query('select "stageId" from "Lead" where id=$1', [ag.id])).rows[0].stageId === agPot.id, JSON.stringify(r2.data));
  r2 = await action('reorderLeads', [[{ stageName: 'Нет такого', ids: [ag.id] }]], { cookie: ADMd });
  check('этапа с таким названием нет у менеджера — ошибка', r2.data?.ok === false && String(r2.data.error).includes('нет этапа'), JSON.stringify(r2.data));
  await action('setLeadStage', [ag.id, ag.stageId], { cookie: ADMd, path: '/leads/' + ag.id });

  check('новые записи «Создана заявка №N» не пишутся (0.15.2)', Number((await db.query(`select count(*) from "LeadEvent" where text like 'Создана заявка №%' and id <> 'legacy-created-lead'`)).rows[0].count) === 0);
  check('удаление заявки записано в историю', Number((await db.query(`select count(*) from "LeadEvent" where text like 'Удалена заявка №%'`)).rows[0].count) > 0);

  // Файлы
  const upload = async (cookie, name, type, body, leadId = l.id) => {
    const fd = new FormData();
    fd.append('file', new Blob([body], { type }), name);
    const res = await fetch(`${BASE}/api/leads/${leadId}/attachments`, { method: 'POST', body: fd, headers: { Cookie: cookie }, redirect: 'manual' });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  let up = await upload(MGR1p, 'Договор №5.txt', 'text/plain', 'Привет, файл');
  check('загрузка файла', up.status === 200 && up.data?.ok && up.data.attachment.fileName === 'Договор №5.txt' && up.data.attachment.size > 0, JSON.stringify(up));
  const att1 = up.data?.attachment?.id;
  let fr = await fetch(`${BASE}/api/attachments/${att1}`, { headers: { Cookie: MGR1p } });
  const ftext = await fr.text();
  check('скачивание файла владельцем', fr.status === 200 && ftext === 'Привет, файл' && (fr.headers.get('content-disposition') || '').includes("filename*=UTF-8''"), fr.status);
  check('файл не кэшируется браузером (no-store)', (fr.headers.get('cache-control') || '').includes('no-store'), fr.headers.get('cache-control'));
  fr = await fetch(`${BASE}/api/attachments/${att1}`, { headers: { Cookie: MGR2p } });
  check('чужой менеджер не скачивает файл', fr.status === 404, fr.status);
  up = await upload(MGR2p, 'x.txt', 'text/plain', 'x');
  check('чужой менеджер не загружает файл', up.status === 403, up.status);
  up = await upload(MGR1p, 'big.bin', 'application/octet-stream', new Uint8Array(10_000_001));
  check('файл больше 10 МБ — отказ', up.status === 413, up.status);
  up = await upload(MGR1p, 'evil.html', 'text/html', '<script>alert(1)</script>');
  fr = await fetch(`${BASE}/api/attachments/${up.data?.attachment?.id}`, { headers: { Cookie: MGR1p } });
  check('HTML отдаётся только как скачивание', fr.headers.get('content-type') === 'application/octet-stream'
    && (fr.headers.get('content-disposition') || '').startsWith('attachment') && fr.headers.get('x-content-type-options') === 'nosniff');
  fr = await fetch(`${BASE}/api/attachments/${up.data?.attachment?.id}`, { method: 'DELETE', headers: { Cookie: MGR1p } });
  check('неотправленный файл можно убрать', fr.status === 200 && Number((await db.query('select count(*) from "Attachment" where id=$1', [up.data?.attachment?.id])).rows[0].count) === 0, fr.status);
  const ADMf = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  const upA = await upload(ADMf, 'admin.txt', 'text/plain', 'a');
  r2 = await action('addComment', [l.id, 'с чужим файлом', [upA.data?.attachment?.id]], { cookie: MGR1p, path: '/leads/' + l.id });
  check('нельзя прикрепить чужой загруженный файл', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, '', [att1]], { cookie: MGR1p, path: '/leads/' + l.id });
  check('запись только с файлом', r2.data?.ok === true && r2.data.item.attachments.length === 1 && r2.data.item.attachments[0].id === att1, JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, 'ещё раз', [att1]], { cookie: MGR1p, path: '/leads/' + l.id });
  check('отправленный файл повторно не прикрепить', r2.data?.ok === false, JSON.stringify(r2.data));
  fr = await fetch(`${BASE}/api/attachments/${att1}`, { method: 'DELETE', headers: { Cookie: MGR1p } });
  check('файл из истории удалить нельзя', fr.status === 400, fr.status);
  r2 = await action('addComment', [l.id, '   ', []], { cookie: MGR1p, path: '/leads/' + l.id });
  check('пустая запись без файлов — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('файл виден в чаттере', pl.html.includes('Договор №5.txt') && pl.html.includes('/api/attachments/' + att1));
  fr = await fetch(`${BASE}/api/attachments/${att1}`, { redirect: 'manual' });
  check('без входа файл недоступен', fr.status !== 200, fr.status);
}

console.log('\n▶ Этапы: у каждого менеджера свои (этап 8)');
{
  const MGR1s = (await login('manager1@detroid.ru', 'manager123')).cookie;
  const MGR2s = (await login('manager2@detroid.ru', 'manager123')).cookie;
  const ADMs = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  const DEFAULTS = ['Новый', 'Перезвонить', 'Вышел на ЛПР', 'Потенциальный', 'Уехали, ждем заявку'];
  const namesOf = async (id) => (await db.query('select name from "Stage" where "ownerId"=$1 order by position', [id])).rows.map((x) => x.name);
  check('стандартные этапы у менеджеров', JSON.stringify(await namesOf(m1)) === JSON.stringify(DEFAULTS) && JSON.stringify(await namesOf(m2)) === JSON.stringify(DEFAULTS),
    JSON.stringify(await namesOf(m1)));
  // 0.14.2: старые «Уехали» + «Ждем заявку» объединены (prepare-db, шаг 6), лиды перенесены.
  const merged = (await db.query(`select l.company, s.name from "Lead" l join "Stage" s on s.id=l."stageId" where l.company in ('ООО «ФудМаркет»', 'ИП Гребнев')`)).rows;
  check('«Уехали» и «Ждем заявку» объединены в «Уехали, ждем заявку» вместе с лидами', merged.length === 2 && merged.every((x) => x.name === 'Уехали, ждем заявку')
    && Number((await db.query(`select count(*) from "Stage" where name in ('Уехали', 'Ждем заявку')`)).rows[0].count) === 0, JSON.stringify(merged));
  check('у всех лидов есть этап своего менеджера', Number((await db.query(
    'select count(*) from "Lead" l left join "Stage" s on s.id=l."stageId" where s.id is null or s."ownerId"<>l."assignedManagerId"')).rows[0].count) === 0);

  let p = await page('/leads', MGR1s + '; sidebar_state=open');
  check('менеджер: колонки из его этапов + «Добавить этап»', p.status === 200 && DEFAULTS.every((n) => p.html.includes(`data-stage-column="${n}"`)) && p.html.includes('Добавить этап')
    && p.html.includes('class="w-44 shrink-0 pt-1"'));
  check('кнопка «Создать лид» (h-8) и заголовок «Воронка лидов»', /<button[^>]*h-8[^>]*>.{0,400}Создать лид/s.test(p.html) && p.html.includes('>Воронка лидов</h1>'));
  check('плиток-показателей над доской нет (0.11.2)', !p.html.includes('data-board-kpi') && !p.html.includes('Лидов в работе'));
  check('карточка: звёзды, часы, аватар, тег менеджера', p.html.includes('aria-label="Приоритет: Высокий приоритет"') && p.html.includes('Звонок не запланирован')
    && p.html.includes((await db.query('select name from "User" where id=$1', [m1])).rows[0].name + '</span>'));
  p = await page('/leads', ADMs);
  check('админ (все доски): подсказка, этапы не редактируются', p.html.includes('У каждого менеджера свои этапы') && !p.html.includes('Добавить этап'));
  p = await page('/leads?manager=' + m1, ADMs);
  check('админ на доске менеджера может менять этапы', p.html.includes('Добавить этап'));

  // Создание
  let r = await action('createStage', [{ name: '  Тендер  ' }], { cookie: MGR1s });
  check('менеджер создаёт этап (в конец)', r.data?.ok === true && r.data.stage.name === 'Тендер' && r.data.stage.position === 5, JSON.stringify(r.data));
  const tender = r.data?.stage;
  r = await action('createStage', [{ name: 'тендер' }], { cookie: MGR1s });
  check('дубль названия — ошибка', r.data?.ok === false && String(r.data.error).includes('уже есть'), JSON.stringify(r.data));
  r = await action('createStage', [{ name: '   ' }], { cookie: MGR1s });
  check('пустое название — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'x'.repeat(41) }], { cookie: MGR1s });
  check('слишком длинное название — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'Админский' }], { cookie: ADMs });
  check('админ без выбранной доски не создаёт этап', r.data?.ok === false && String(r.data.error).includes('доску менеджера'), JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'Админский', managerId: adminId }], { cookie: ADMs });
  check('этапы только у менеджеров', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'Только у второго', managerId: m2 }], { cookie: ADMs });
  check('админ создаёт этап на доске менеджера', r.data?.ok === true && r.data.stage.ownerId === m2, JSON.stringify(r.data));
  const second = r.data?.stage;
  r = await action('createStage', [{ name: 'Чужой', managerId: m2 }], { cookie: MGR1s });
  check('менеджер создаёт этап только себе', r.data?.ok === true && r.data.stage.ownerId === m1, JSON.stringify(r.data));
  const own = r.data?.stage;
  p = await page('/leads', MGR1s);
  check('этапы не общие: чужого этапа нет на доске', p.html.includes('data-stage-column="Тендер"') && !p.html.includes('Только у второго'));
  p = await page('/leads', MGR2s);
  check('…и у второго менеджера свой набор', p.html.includes('data-stage-column="Только у второго"') && !p.html.includes('data-stage-column="Тендер"'));

  // Переименование и цвет
  r = await action('renameStage', [tender.id, 'Тендер / конкурс'], { cookie: MGR2s });
  check('чужой этап не переименовать', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('renameStage', [tender.id, 'Новый'], { cookie: MGR1s });
  check('переименование в существующее — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('renameStage', [tender.id, 'Тендер / конкурс'], { cookie: MGR1s });
  check('переименование этапа', r.data?.ok === true && (await db.query('select name from "Stage" where id=$1', [tender.id])).rows[0].name === 'Тендер / конкурс', JSON.stringify(r.data));
  const nv = await stageOf(m1, 'Новый');
  const inNew = (await db.query('select id from "Lead" where "stageId"=$1', [nv.id])).rows.map((x) => x.id);
  r = await action('renameStage', [nv.id, 'Новые'], { cookie: MGR1s });
  check('переименование этапа с лидами — запись в истории', r.data?.ok === true && inNew.length > 0 && Number((await db.query(
    `select count(*) from "LeadEvent" where "leadId" = any($1) and text = 'Этап «Новый» переименован в «Новые»'`, [inNew])).rows[0].count) === inNew.length);
  r = await action('renameStage', [nv.id, 'Новый'], { cookie: ADMs });
  check('админ переименовывает этап менеджера', r.data?.ok === true, JSON.stringify(r.data));
  r = await action('setStageColor', [tender.id, 'red; drop'], { cookie: MGR1s });
  check('некорректный цвет — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('setStageColor', [tender.id, 'pink'], { cookie: MGR1s });
  check('смена цвета этапа', r.data?.ok === true && (await db.query('select color from "Stage" where id=$1', [tender.id])).rows[0].color === 'pink', JSON.stringify(r.data));

  // Порядок
  const ids1 = (await db.query('select id from "Stage" where "ownerId"=$1 order by position', [m1])).rows.map((x) => x.id);
  r = await action('reorderStages', [{ ids: [...ids1].reverse() }], { cookie: MGR1s });
  check('перестановка этапов', r.data?.ok === true && (await namesOf(m1))[0] === 'Чужой', JSON.stringify(r.data));
  r = await action('reorderStages', [{ ids: ids1.slice(1) }], { cookie: MGR1s });
  check('неполный список этапов — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('reorderStages', [{ ids: [...ids1.slice(1), second.id] }], { cookie: MGR1s });
  check('чужой этап в списке — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('reorderStages', [{ ids: ids1, managerId: m1 }], { cookie: ADMs });
  check('админ возвращает порядок на доске менеджера', r.data?.ok === true && (await namesOf(m1))[0] === 'Новый', JSON.stringify(r.data));

  // Удаление
  const ivan = (await db.query(`select id, "stageId", position from "Lead" where company='ООО «Сибирь-Авто»'`)).rows[0];
  await action('setLeadStage', [ivan.id, tender.id], { cookie: MGR1s, path: '/leads/' + ivan.id });
  r = await action('deleteStage', [tender.id, null], { cookie: MGR1s });
  check('этап с лидами без выбора этапа не удалить', r.data?.ok === false && String(r.data.error).includes('перенести'), JSON.stringify(r.data));
  r = await action('deleteStage', [tender.id, second.id], { cookie: MGR1s });
  check('перенос в этап другого менеджера — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('deleteStage', [tender.id, own.id], { cookie: MGR2s });
  check('чужой этап не удалить', r.data?.ok === false, JSON.stringify(r.data));
  const back = (await db.query('select id, name from "Stage" where id=$1', [ivan.stageId])).rows[0];
  const backCount = Number((await db.query('select count(*) from "Lead" where "stageId"=$1', [back.id])).rows[0].count);
  r = await action('deleteStage', [tender.id, back.id], { cookie: MGR1s });
  const ivanNow = (await db.query('select "stageId", position from "Lead" where id=$1', [ivan.id])).rows[0];
  check('удаление этапа с переносом лидов (в конец колонки)', r.data?.ok === true && r.data.moved === 1 && ivanNow.stageId === back.id && ivanNow.position === backCount, JSON.stringify({ r: r.data, ivanNow, backCount }));
  const evDel = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [ivan.id])).rows[0];
  check('перенос при удалении записан в историю', evDel?.changes?.[0]?.from === 'Тендер / конкурс (удалён)' && evDel.changes[0].to === back.name, JSON.stringify(evDel));
  r = await action('deleteStage', [own.id, null], { cookie: MGR1s });
  check('удаление пустого этапа', r.data?.ok === true && r.data.moved === 0, JSON.stringify(r.data));
  r = await action('deleteStage', [second.id, null], { cookie: ADMs });
  check('админ удаляет этап менеджера', r.data?.ok === true, JSON.stringify(r.data));
  check('позиции этапов без дыр', JSON.stringify((await db.query('select position from "Stage" where "ownerId"=$1 order by position', [m1])).rows.map((x) => x.position)) === '[0,1,2,3,4]');
  check('ничего не потеряно: этапы снова стандартные', JSON.stringify(await namesOf(m1)) === JSON.stringify(DEFAULTS) && JSON.stringify(await namesOf(m2)) === JSON.stringify(DEFAULTS));
  await action('reorderLeads', [[{ stageId: back.id, ids: (await db.query('select id from "Lead" where "stageId"=$1 order by position', [back.id])).rows.map((x) => x.id) }]], { cookie: MGR1s });

  console.log('\n▶ Приоритет (звёзды)');
  const tl = (await db.query(`select id, priority from "Lead" where company='ООО «ТрансЛогистик»'`)).rows[0];
  const evPBefore = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [tl.id])).rows[0].count);
  r = await action('setLeadPriority', [tl.id, 2], { cookie: MGR1s });
  const evP = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [tl.id])).rows[0];
  check('смена приоритета', r.data?.ok === true && (await db.query('select priority from "Lead" where id=$1', [tl.id])).rows[0].priority === 2, JSON.stringify(r.data));
  check('приоритет в историю не пишется (0.12.2)', Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [tl.id])).rows[0].count) === evPBefore
    && !(evP?.changes ?? []).some((c) => c.field === 'Приоритет'), JSON.stringify(evP));
  for (const bad of [4, -1, 1.5, '2']) {
    r = await action('setLeadPriority', [tl.id, bad], { cookie: MGR1s });
    check(`некорректный приоритет ${JSON.stringify(bad)} — ошибка`, r.data?.ok === false, JSON.stringify(r.data));
  }
  r = await action('setLeadPriority', [tl.id, 0], { cookie: MGR2s });
  check('чужой менеджер не меняет приоритет', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('setLeadPriority', [tl.id, 0], { cookie: MGR1s });
  check('сброс приоритета до 0', r.data?.ok === true && (await db.query('select priority from "Lead" where id=$1', [tl.id])).rows[0].priority === 0);
  p = await page('/leads', MGR1s);
  check('на карточке 0 звёзд после сброса', p.html.includes('aria-label="Приоритет: Без приоритета"'));
  await action('setLeadPriority', [tl.id, tl.priority], { cookie: MGR1s });
  p = await page('/clients', ADMs);
  check('«Клиенты»: название этапа из воронки менеджера', p.html.includes('Перезвонить') && p.html.includes('Вышел на ЛПР'));

  console.log('\n▶ Удаление записей чаттера');
  r = await action('addComment', [tl.id, 'Запись менеджера на удаление'], { cookie: MGR1s, path: '/leads/' + tl.id });
  const noteM = r.data?.item?.id;
  r = await action('addComment', [tl.id, 'Запись админа'], { cookie: ADMs, path: '/leads/' + tl.id });
  const noteA = r.data?.item?.id;
  r = await action('deleteFeedItem', [tl.id, 'note', noteA], { cookie: MGR1s, path: '/leads/' + tl.id });
  check('менеджер удаляет запись админа (0.12.2)', r.data?.ok === true && Number((await db.query('select count(*) from "Comment" where id=$1', [noteA])).rows[0].count) === 0, JSON.stringify(r.data));
  r = await action('deleteFeedItem', [tl.id, 'note', noteM], { cookie: MGR2s, path: '/leads/' + tl.id });
  check('чужой менеджер не удаляет записи лида', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('deleteFeedItem', [tl.id, 'note', noteM], { cookie: MGR1s, path: '/leads/' + tl.id });
  check('автор удаляет свою запись', r.data?.ok === true && Number((await db.query('select count(*) from "Comment" where id=$1', [noteM])).rows[0].count) === 0, JSON.stringify(r.data));
  r = await action('addComment', [tl.id, 'Запись менеджера для админа'], { cookie: MGR1s, path: '/leads/' + tl.id });
  r = await action('deleteFeedItem', [tl.id, 'note', r.data?.item?.id], { cookie: ADMs, path: '/leads/' + tl.id });
  check('админ удаляет любую запись', r.data?.ok === true, JSON.stringify(r.data));
  const evMine = (await db.query(`select id from "LeadEvent" where "leadId"=$1 and "authorId"=$2 order by "createdAt" desc limit 1`, [tl.id, m1])).rows[0];
  r = await action('deleteFeedItem', [tl.id, 'event', evMine.id], { cookie: MGR1s, path: '/leads/' + tl.id });
  check('удаление записи истории («… (Этап)»)', r.data?.ok === true && Number((await db.query('select count(*) from "LeadEvent" where id=$1', [evMine.id])).rows[0].count) === 0, JSON.stringify(r.data));
  await db.query(`insert into "LeadEvent"(id, "leadId", "authorId", "authorName", changes, "createdAt") values ('zsysev1', $1, null, 'Система', '[{"field":"Этап","from":"Новый","to":"Перезвонить"}]', now())`, [tl.id]);
  const evOther = (await db.query(`select id from "LeadEvent" where "leadId"=$1 and ("authorId" is null or "authorId"<>$2) limit 1`, [tl.id, m1])).rows[0];
  check('есть чужая/системная запись истории для проверки', !!evOther);
  if (evOther) {
    r = await action('deleteFeedItem', [tl.id, 'event', evOther.id], { cookie: MGR1s, path: '/leads/' + tl.id });
    check('менеджер удаляет и чужую/системную запись истории (0.12.2)', r.data?.ok === true && Number((await db.query('select count(*) from "LeadEvent" where id=$1', [evOther.id])).rows[0].count) === 0, JSON.stringify(r.data));
  }
  r = await action('deleteFeedItem', [tl.id, 'hack', noteA], { cookie: ADMs, path: '/leads/' + tl.id });
  check('неизвестный тип записи — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  // запись с файлом: файл удаляется с диска
  const fd = new FormData();
  fd.append('file', new Blob(['удали меня'], { type: 'text/plain' }), 'удалить.txt');
  const up = await (await fetch(`${BASE}/api/leads/${tl.id}/attachments`, { method: 'POST', body: fd, headers: { Cookie: MGR1s } })).json();
  r = await action('addComment', [tl.id, 'с файлом', [up.attachment.id]], { cookie: MGR1s, path: '/leads/' + tl.id });
  const fileOnDisk = fs.existsSync(path.join(UPLOADS, up.attachment.id));
  r = await action('deleteFeedItem', [tl.id, 'note', r.data.item.id], { cookie: MGR1s, path: '/leads/' + tl.id });
  const fr = await fetch(`${BASE}/api/attachments/${up.attachment.id}`, { headers: { Cookie: MGR1s } });
  check('запись с файлом удалена вместе с файлом (БД и диск)', r.data?.ok === true && fileOnDisk && !fs.existsSync(path.join(UPLOADS, up.attachment.id)) && fr.status === 404,
    JSON.stringify({ r: r.data, fileOnDisk, status: fr.status }));
  const pl = await page('/leads/' + tl.id, MGR1s);
  check('в чаттере есть кнопка удаления записи', pl.html.includes('aria-label="Удалить запись"'));
}

console.log('\n▶ Отключение с передачей лидов');
const MGR1 = (await login('manager1@detroid.ru', 'manager123')).cookie;
const m1Leads = Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [m1])).rows[0].count);
const m2LeadsBefore = Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [m2])).rows[0].count);
const ordersOf = async (id) => Number((await db.query('select count(*) from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1', [id])).rows[0].count);
const m1Orders = await ordersOf(m1);
const m2OrdersBefore = await ordersOf(m2);
r = await action('setUserActive', [{ id: adminId, active: false }], { cookie: ADMIN, path: '/users' });
check('нельзя отключить себя', r.data?.error === 'Нельзя отключить собственную учётную запись', JSON.stringify(r.data));
r = await action('setUserActive', [{ id: m1, active: false, transferToId: m1 }], { cookie: ADMIN, path: '/users' });
check('нельзя передать лиды самому отключаемому', r.data?.ok === false, JSON.stringify(r.data));
const m1LeadStages = (await db.query('select l.id, s.name from "Lead" l join "Stage" s on s.id=l."stageId" where l."assignedManagerId"=$1', [m1])).rows;
const tTransfer = (await db.query('select now() t')).rows[0].t;
r = await action('setUserActive', [{ id: m1, active: false, transferToId: m2 }], { cookie: ADMIN, path: '/users' });
check(`отключение + передача ${m1Leads} лидов`, r.data?.ok === true && r.data.transferred === m1Leads && r.data.user.isActive === false, JSON.stringify(r.data));
const m2LeadsAfter = Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [m2])).rows[0].count);
check('лиды в БД у нового менеджера', m2LeadsAfter === m2LeadsBefore + m1Leads, `${m2LeadsBefore} → ${m2LeadsAfter}`);
check(`передача лидов записана в историю (${m1Leads})`, Number((await db.query(`select count(*) from "LeadEvent" where changes::text like '%Ответственный%' and "createdAt" >= $1`, [tTransfer])).rows[0].count) === m1Leads);
{
  const now = (await db.query('select l.id, s.name, s."ownerId" from "Lead" l join "Stage" s on s.id=l."stageId" where l.id = any($1)', [m1LeadStages.map((x) => x.id)])).rows;
  check('при передаче этап подобран у нового менеджера (по названию)', now.length === m1LeadStages.length
    && now.every((x) => x.ownerId === m2 && x.name === m1LeadStages.find((y) => y.id === x.id).name), JSON.stringify(now));
}
check('при отключении теги лидов перешли в набор нового менеджера', Number((await db.query(`select count(*) from "LeadTag" lt join "Tag" t on t.id=lt."tagId" join "Lead" l on l.id=lt."leadId" where l."assignedManagerId"=$1 and t."ownerId"<>$1`, [m2])).rows[0].count) === 0
  && Number((await db.query(`select count(*) from "LeadTag" lt join "Lead" l on l.id=lt."leadId" where l.id = any($1)`, [m1LeadStages.map((x) => x.id)])).rows[0].count) > 0);
check(`заявки (${m1Orders}) перешли вместе с лидами`, m1Orders > 0 && (await ordersOf(m2)) === m2OrdersBefore + m1Orders && (await ordersOf(m1)) === 0);
p = await page('/leads', MGR1);
check('сессия отключённого завершена', p.status === 307, `${p.status} ${p.location}`);
const l1 = await login('manager1@detroid.ru', 'manager123');
check('отключённый не может войти', !l1.cookie && String(l1.data?.error).includes('отключена'), JSON.stringify(l1.data));

r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', assignedManagerId: m1 }], { cookie: ADMIN });
check('нельзя назначить лид отключённому', r.data?.error === 'Менеджер отключён — выберите другого', JSON.stringify(r.data));
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', inn: '12345', assignedManagerId: m3 }], { cookie: ADMIN });
check('создание лида: некорректный ИНН — ошибка (0.12.3)', r.data?.ok === false && String(r.data.error).includes('ИНН'), JSON.stringify(r.data));
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', email: 'не-почта', assignedManagerId: m3 }], { cookie: ADMIN });
check('создание лида: некорректный e-mail — ошибка (0.14.4)', r.data?.ok === false && r.data.error === 'Некорректный e-mail', JSON.stringify(r.data));
r = await action('createLead', [{ company: 'ООО «ИНН-Тест»', phone: '+7 900 000-00-01', inn: ' 7712 345 678 ', email: ' Logist@Test.RU ', contactName: 'Иван', assignedManagerId: m3 }], { cookie: ADMIN });
check('создание лида: e-mail сохранён (0.14.4)', r.data?.ok === true && r.data.lead.email === 'logist@test.ru', JSON.stringify(r.data?.lead?.email));
check('создание лида: 4 поля, ИНН сохранён, первый этап, приоритет 0 (0.12.3)', r.data?.ok === true && r.data.lead.inn === '7712345678' && r.data.lead.contactName === 'Иван'
  && r.data.lead.stage.name === 'Новый' && r.data.lead.priority === 0 && r.data.lead.nextCallDate === null, JSON.stringify(r.data));
if (r.data?.lead?.id) await action('deleteLead', [r.data.lead.id], { cookie: ADMIN });
r = await action('createLead', [{ company: 'ООО «Тест-Груз»', phone: '+7 900 000-00-00', priority: 2, assignedManagerId: m3 }], { cookie: ADMIN });
check('лид новому менеджеру (первый этап его воронки)', r.data?.ok === true && r.data.lead.assignedManager.id === m3 && r.data.lead.stage.name === 'Новый'
  && r.data.lead.priority === 2, JSON.stringify(r.data));
const newLeadId = r.data?.lead?.id;
check('новому менеджеру созданы 5 стандартных этапов (0.14.2)', JSON.stringify((await db.query('select name from "Stage" where "ownerId"=$1 order by position', [m3])).rows.map((x) => x.name))
  === JSON.stringify(['Новый', 'Перезвонить', 'Вышел на ЛПР', 'Потенциальный', 'Уехали, ждем заявку']));
const m3Callback = await stageOf(m3, 'Перезвонить');
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', assignedManagerId: m3, stageId: (await stageOf(m2, 'Новый')).id }], { cookie: ADMIN });
check('нельзя создать лида в этапе другого менеджера', r.data?.ok === false, JSON.stringify(r.data));
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', assignedManagerId: m3, priority: 5 }], { cookie: ADMIN });
check('приоритет больше 3 — ошибка', r.data?.ok === false, JSON.stringify(r.data));
r = await action('updateLead', [{ id: newLeadId, assignedManagerId: m1 }], { cookie: ADMIN });
check('нельзя переназначить на отключённого', r.data?.error === 'Менеджер отключён — выберите другого', JSON.stringify(r.data));
r = await action('updateLead', [{ id: newLeadId, stageId: m3Callback.id }], { cookie: ADMIN });
check('редактирование лида (смена этапа)', r.data?.ok === true && r.data.lead.stage.id === m3Callback.id, JSON.stringify(r.data));

r = await action('reorderLeads', [[{ stageId: m3Callback.id, ids: [newLeadId] }]], { cookie: MGR2 });
check('менеджер не двигает чужие лиды', r.data?.ok === false, JSON.stringify(r.data));
r = await action('deleteLead', [newLeadId], { cookie: MGR2 });
check('менеджер не удаляет чужие лиды', r.data?.ok === false, JSON.stringify(r.data));
r = await action('deleteLead', [newLeadId], { cookie: MGR3 });
check('владелец удаляет свой лид', r.data?.ok === true, JSON.stringify(r.data));

r = await action('setUserActive', [{ id: m1, active: true }], { cookie: ADMIN, path: '/users' });
check('включение доступа', r.data?.ok === true && r.data.user.isActive === true, JSON.stringify(r.data));
check('включённый снова входит', !!(await login('manager1@detroid.ru', 'manager123')).cookie);

console.log('\n▶ Страницы');
p = await page('/leads?manager=' + m2, ADMIN);
check('фильтр по менеджеру + поиск на доске', p.status === 200 && p.html.includes('Поиск лидов'), p.status);
p = await page('/leads', ADMIN);
check('новый сотрудник доступен для поиска доски', p.html.includes('Пётр Новиков-Старший'));

console.log('\n▶ Интерфейс (этап 6)');
check('заголовок вкладки «CRM Детроид»', p.html.includes('<title>CRM Детроид</title>'));
check('поиск в шапке с подсказкой «Поиск»', p.html.includes('placeholder="Поиск"') && p.html.includes('aria-label="Поиск лидов"'));
check('нет фильтра «Сумма от–до»', !p.html.includes('Сумма сделки от') && !p.html.includes('Сумма, ₽'));
check('нет подзаголовка «Канбан-доска…»', !p.html.includes('Канбан-доска'));
check('нет выпадающего списка «Менеджер:» на доске', !p.html.includes('id="manager-filter"'));
check('на карточках и в колонках нет сумм', !p.html.includes('<!-- --> ₽'), (p.html.match(/.{40}<!-- --> ₽.{0,10}/) || [''])[0]);
check('написание «Детроид» (без «Детройд»)', !p.html.includes('Детройд') && p.html.includes('Детроид'));
check('меню узкое по умолчанию (0.14.3), кнопка «Развернуть меню»', p.html.includes('data-collapsed="true"') && p.html.includes('aria-label="Развернуть меню"') && !p.html.includes('Версия <!-- -->'));
p = await page('/leads', ADMIN + '; sidebar_state=open');
check(`развёрнутое меню берётся из cookie (без мигания) + версия ${PKG_VERSION} (как в package.json)`, p.html.includes('data-collapsed="false"') && p.html.includes(`Версия <!-- -->${PKG_VERSION}`));
check('страницы на всю ширину, колонки доски растягиваются (0.14.4)', !p.html.includes('max-w-[109rem]') && p.html.includes('min-w-[18.25rem] flex-1 basis-0'));
check('кнопка мобильного меню', p.html.includes('aria-label="Открыть меню"'));
p = await page('/leads', ADMIN + '; sidebar_state=open');
check('оформление v0.11: группы меню и профиль внизу меню', ['Продажи', 'Отчёты', 'Управление'].every((t) => p.html.includes(t)) && p.html.includes('aria-label="Меню профиля"'));
check('акцент по умолчанию — лаванда', p.html.includes('data-accent="lavender"'));
p = await page('/leads', ADMIN + '; crm-accent=emerald');
check('акцент берётся из cookie (без мигания)', p.html.includes('data-accent="emerald"'));
p = await page('/leads', ADMIN + '; crm-accent=evil"x');
check('неизвестный акцент → лаванда', p.html.includes('data-accent="lavender"') && !p.html.includes('evil'));
{
  // Компактный масштаб 0.11.1: корневой шрифт 90%, размеров в px в классах нет.
  const cssHref = (p.html.match(/href="(\/_next\/static\/css\/[^"]+\.css)"/) || [])[1];
  const css = cssHref ? await (await fetch(BASE + cssHref)).text() : '';
  check('компактный масштаб: html { font-size: 90% }', /html\{font-size:90%\}/.test(css.replace(/\s+/g, '')), cssHref);
  check('в разметке нет произвольных размеров в px (кроме 1px)', !/\[(?:[^\]"]*[^0-9.])?(?:[2-9]|\d{2,})(?:\.\d+)?px/.test(p.html.replace(/backdrop-blur-\[\d+px\]/g, '')));
}
const loginHtml = (await page('/login')).html;
check('на странице входа нет «логистическая компания»', !loginHtml.includes('логистическая компания') && !loginHtml.includes('Детройд'));
p = await page('/leads?manager=' + m3, ADMIN);
check('чип «Доска: ФИО» на доске менеджера', p.html.includes('Доска: ') && p.html.includes('Пётр Новиков-Старший') && p.html.includes('Вернуться ко всем менеджерам'));
p = await page('/orders', ADMIN);
check('в «Заявках» поиск в шапке ищет заявки (0.14)', p.status === 200 && p.html.includes('aria-label="Поиск заявок"') && !p.html.includes('aria-label="Поиск лидов"'));
p = await page('/leads?manager=nonexistent', ADMIN);
check('неизвестный менеджер в ссылке → все доски', p.status === 307 && p.location === '/leads', `${p.status} ${p.location}`);

console.log('\n▶ Удаление менеджера');
const nameOf = async (id) => (await db.query('select name from "User" where id=$1', [id])).rows[0]?.name;
const leadsOf = async (id) => Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [id])).rows[0].count);
const m1Name = await nameOf(m1);
const m2Name = await nameOf(m2);
const m3Name = await nameOf(m3);
const MGR2d = (await login('manager2@detroid.ru', 'manager123')).cookie;
r = await action('deleteUser', [{ id: m1, confirmName: m1Name }], { cookie: MGR2d, path: '/users' });
check('менеджер не может удалять', r.data?.error === 'Доступно только администратору', JSON.stringify(r.data));
r = await action('deleteUser', [{ id: adminId, confirmName: await nameOf(adminId) }], { cookie: ADMIN, path: '/users' });
check('нельзя удалить себя', r.data?.error === 'Нельзя удалить собственную учётную запись', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Второй Админ', email: 'admin2@detroid.ru', password: 'Admin2Pass', role: 'ADMIN' }], { cookie: ADMIN, path: '/users' });
r = await action('deleteUser', [{ id: r.data?.user?.id, confirmName: 'Второй Админ' }], { cookie: ADMIN, path: '/users' });
check('администратора удалить нельзя', r.data?.ok === false && String(r.data.error).includes('только менеджера'), JSON.stringify(r.data));
r = await action('deleteUser', [{ id: m1, confirmName: 'кто-то другой' }], { cookie: ADMIN, path: '/users' });
check('без подтверждения имени не удаляется', r.data?.ok === false && String(r.data.error).includes('имя'), JSON.stringify(r.data));
const m2LeadsNow = await leadsOf(m2);
r = await action('deleteUser', [{ id: m2, confirmName: m2Name }], { cookie: ADMIN, path: '/users' });
check('менеджера с лидами без передачи не удалить', m2LeadsNow > 0 && r.data?.ok === false && String(r.data.error).includes('лиды'), JSON.stringify(r.data));
r = await action('deleteUser', [{ id: m2, confirmName: m2Name, transferToId: m2 }], { cookie: ADMIN, path: '/users' });
check('нельзя передать лиды самому удаляемому', r.data?.ok === false, JSON.stringify(r.data));
r = await action('deleteUser', [{ id: m2, confirmName: m2Name, transferToId: adminId }], { cookie: ADMIN, path: '/users' });
check('лиды можно передать только менеджеру', r.data?.ok === false && String(r.data.error).includes('активному менеджеру'), JSON.stringify(r.data));

// manager1 — без лидов (передал при отключении), но автор комментариев и заявок.
const m1Comments = Number((await db.query('select count(*) from "Comment" where "authorId"=$1', [m1])).rows[0].count);
const m1CreatedOrders = Number((await db.query('select count(*) from "Order" where "createdById"=$1', [m1])).rows[0].count);
const commentLead = (await db.query('select "leadId" from "Comment" where "authorId"=$1 limit 1', [m1])).rows[0]?.leadId;
r = await action('deleteUser', [{ id: m1, confirmName: '  ' + m1Name.toUpperCase() + ' ' }], { cookie: ADMIN, path: '/users' });
check('удаление менеджера без лидов', r.data?.ok === true && r.data.transferred === 0, JSON.stringify(r.data));
check('пользователь удалён из БД', !(await userId('manager1@detroid.ru')));
const keptComments = Number((await db.query('select count(*) from "Comment" where "authorId" is null and "authorName"=$1', [m1Name])).rows[0].count);
check(`комментарии (${m1Comments}) сохранились с именем автора`, m1Comments > 0 && keptComments === m1Comments, `${m1Comments} → ${keptComments}`);
const keptOrders = Number((await db.query('select count(*) from "Order" where "createdById" is null and "createdByName"=$1', [m1Name])).rows[0].count);
check(`заявки (${m1CreatedOrders}) сохранились с именем автора`, m1CreatedOrders > 0 && keptOrders === m1CreatedOrders, `${m1CreatedOrders} → ${keptOrders}`);
check('записи истории удалённого сохранили имя', Number((await db.query('select count(*) from "LeadEvent" where "authorId" is null and "authorName"=$1', [m1Name])).rows[0].count) > 0);
p = await page('/leads/' + commentLead, ADMIN);
check('в чате лида — «Имя (удалён)»', p.status === 200 && p.html.includes(m1Name + ' (удалён)'), p.status);
p = await page('/orders', ADMIN);
check('«Заявки» открываются после удаления автора', p.status === 200, p.status);
check('удалённый не может войти', !(await login('manager1@detroid.ru', 'manager123')).cookie);

const m3LeadsBefore = await leadsOf(m3);
const m2OrdersNow = await ordersOf(m2);
r = await action('deleteUser', [{ id: m2, confirmName: m2Name, transferToId: m3 }], { cookie: ADMIN, path: '/users' });
check(`удаление + передача ${m2LeadsNow} лидов`, r.data?.ok === true && r.data.transferred === m2LeadsNow, JSON.stringify(r.data));
check('лиды и заявки у нового менеджера', (await leadsOf(m3)) === m3LeadsBefore + m2LeadsNow && (await ordersOf(m3)) >= m2OrdersNow && m2OrdersNow > 0);
check('переданные лиды — в этапах нового менеджера', Number((await db.query(
  'select count(*) from "Lead" l join "Stage" s on s.id=l."stageId" where l."assignedManagerId"=$1 and s."ownerId"<>$1', [m3])).rows[0].count) === 0);
check('этапы удалённого менеджера удалены', Number((await db.query('select count(*) from "Stage" where "ownerId"=$1', [m2])).rows[0].count) === 0);
p = await page('/leads', MGR2d);
check('сессия удалённого не работает', p.status === 307, `${p.status} ${p.location}`);
p = await page('/leads?manager=' + m2, ADMIN);
check('ссылка на доску удалённого → все доски', p.status === 307 && p.location === '/leads', `${p.status} ${p.location}`);
p = await page('/users', ADMIN);
check('/users без удалённых', p.status === 200 && !p.html.includes('manager2@detroid.ru') && p.html.includes('Удалить сотрудника'));
const MGR3d = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
p = await page('/leads', MGR3d);
check(`новый владелец видит переданные лиды (${m3Name})`, p.status === 200 && p.html.includes('СтройГрупп'), p.status);

// ===========================================================================
console.log('\n▶ Безопасность');
let hres = await fetch(BASE + '/login');
check('X-Frame-Options: DENY', hres.headers.get('x-frame-options') === 'DENY', hres.headers.get('x-frame-options'));
check('X-Content-Type-Options: nosniff', hres.headers.get('x-content-type-options') === 'nosniff');
check('Referrer-Policy: same-origin', hres.headers.get('referrer-policy') === 'same-origin');
check('Permissions-Policy запрещает камеру/микрофон', (hres.headers.get('permissions-policy') ?? '').includes('camera=()'));
check('нет заголовка X-Powered-By', !hres.headers.get('x-powered-by'));

// Ограничение неудачных попыток входа
const ipA = randomIp();
const MSG_BAD = 'Неверный email или пароль';
let lim;
for (let i = 1; i <= 5; i++) lim = await login('admin@detroid.ru', 'wrong-' + i, ipA);
check('5 неверных паролей — обычная ошибка', lim.data?.error === MSG_BAD, JSON.stringify(lim.data));
lim = await login('admin@detroid.ru', 'NewAdminPass1', ipA);
check('6-я попытка (даже с верным паролем) — блокировка', !lim.cookie && /Слишком много неудачных попыток/.test(lim.data?.error ?? ''), JSON.stringify(lim.data));
lim = await login('petr@detroid.ru', 'PetrNewPass1', ipA);
check('с того же IP другой пользователь входит', !!lim.cookie, JSON.stringify(lim.data));
lim = await login('admin@detroid.ru', 'NewAdminPass1');
check('с другого IP заблокированный email входит', !!lim.cookie, JSON.stringify(lim.data));
lim = await login('nobody-' + Date.now() + '@detroid.ru', 'whatever1', ipA);
check('несуществующий email — та же ошибка', lim.data?.error === MSG_BAD, JSON.stringify(lim.data));

const ipB = randomIp();
for (let i = 1; i <= 20; i++) await login(`ghost${i}-${Date.now()}@detroid.ru`, 'wrong-pass', ipB);
lim = await login('petr@detroid.ru', 'PetrNewPass1', ipB);
check('20 неудач с одного IP — IP заблокирован', !lim.cookie && /Слишком много/.test(lim.data?.error ?? ''), JSON.stringify(lim.data));

// Выход отзывает сессию
const devA = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
const devB = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
check('два входа — две cookie', !!devA && !!devB && devA !== devB);
r = await action('logout', [], { cookie: devA });
check('logout → редирект на /login', (r.redirect ?? '').includes('/login'), `${r.status} ${r.redirect}`);
p = await page('/leads', devA);
check('после выхода скопированная cookie не работает', p.status === 307 && (p.location ?? '').includes('/api/auth/logout'), `${p.status} ${p.location}`);
p = await page('/leads', devB);
check('на втором устройстве сессия жива', p.status === 200, p.status);
check('отозванная сессия записана в БД', Number((await db.query('select count(*) from "RevokedSession"')).rows[0].count) >= 1);

// Ограничения длины полей лида
const anyLead = (await db.query('select id from "Lead" order by "createdAt" limit 1')).rows[0].id;
r = await action('updateLead', [{ id: anyLead, company: 'Я'.repeat(201) }], { cookie: ADMIN });
check('компания длиннее 200 — ошибка', r.data?.ok === false && /не длиннее 200/.test(r.data.error), JSON.stringify(r.data));
r = await action('updateLead', [{ id: anyLead, phone: '1'.repeat(51) }], { cookie: ADMIN });
check('телефон длиннее 50 — ошибка', r.data?.ok === false && /не длиннее 50/.test(r.data.error), JSON.stringify(r.data));
r = await action('updateLead', [{ id: anyLead, contactName: 'Б'.repeat(121) }], { cookie: ADMIN });
check('контакт длиннее 120 — ошибка', r.data?.ok === false && /не длиннее 120/.test(r.data.error), JSON.stringify(r.data));

// Доска не загружает тексты примечаний
const marker = 'секретная-заметка-' + Date.now();
r = await action('addComment', [anyLead, marker, []], { cookie: ADMIN, path: '/leads/' + anyLead });
check('примечание добавлено', r.data?.ok === true, JSON.stringify(r.data));
p = await page('/leads', ADMIN);
check('на доске нет текстов примечаний', p.status === 200 && !p.html.includes(marker), p.status);
p = await page('/leads/' + anyLead, ADMIN);
check('на странице лида примечание есть', p.status === 200 && p.html.includes(marker), p.status);

console.log('\n▶ Шаг C: лента по 50 записей, удалённые колонки');
{
  // К этому моменту из менеджеров остался petr@ — его лид, «чужой» менеджер — новый.
  const fl = (await db.query(`select l.id, l."assignedManagerId" m from "Lead" l join "User" u on u.id=l."assignedManagerId" where u.email='petr@detroid.ru' order by l."createdAt" limit 1`)).rows[0];
  const MGR2f = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
  r = await action('createUser', [{ name: 'Чужой Менеджер', email: 'stranger@detroid.ru', password: 'StrangerPass1', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
  check('создан менеджер для проверки доступа', r.data?.ok === true, JSON.stringify(r.data));
  const MGR1f = (await login('stranger@detroid.ru', 'StrangerPass1')).cookie;
  // 60 примечаний с одинаковым временем у части — проверка курсора (createdAt, id).
  await db.query(`insert into "Comment"(id, text, "leadId", "authorId", "createdAt")
    select 'zfeed' || lpad(g::text, 3, '0'), 'Пачка-' || g, $1, $2,
           timestamp '2026-01-01' + (case when g <= 30 then 0 else g end) * interval '1 minute'
    from generate_series(1, 60) g`, [fl.id, fl.m]);
  // 0.12.2: вперемешку — 20 скрытых записей о правках полей клиента и 5 видимых «Этап».
  await db.query(`insert into "LeadEvent"(id, "leadId", "authorId", changes, "createdAt")
    select 'zhid' || lpad(g::text, 3, '0'), $1, $2, '[{"field":"Телефон","from":"1","to":"2"}]'::jsonb,
           timestamp '2026-01-01' + (g * 3) * interval '1 minute'
    from generate_series(1, 20) g`, [fl.id, fl.m]);
  await db.query(`insert into "LeadEvent"(id, "leadId", "authorId", changes, "createdAt")
    select 'zvis' || lpad(g::text, 3, '0'), $1, $2, '[{"field":"Этап","from":"А","to":"Б"}]'::jsonb,
           timestamp '2026-01-01' + (g * 7) * interval '1 minute'
    from generate_series(1, 5) g`, [fl.id, fl.m]);
  // Чаттер лида (0.14): без записей заявок и без смен их статуса.
  const VISIBLE_EV = `"orderId" is null and (text is not null or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(changes::jsonb)='array' then changes::jsonb else '[]'::jsonb end) c
      where c->>'field' in ('Этап','Ответственный')))`;
  const totalNotes = Number((await db.query('select count(*) from "Comment" where "leadId"=$1', [fl.id])).rows[0].count);
  const totalEvents = Number((await db.query(`select count(*) from "LeadEvent" where "leadId"=$1 and ${VISIBLE_EV}`, [fl.id])).rows[0].count);
  const total = totalNotes + totalEvents;
  p = await page('/leads/' + fl.id, MGR2f);
  const shown = (p.html.match(/data-feed-id=/g) || []).length;
  check('страница лида: показано 50 записей ленты', p.status === 200 && shown === 50, `${shown} из ${total}`);
  check('кнопка «Показать ещё»', p.html.includes('Показать ещё'));
  // Весь путь подгрузки: собираем все записи страницами по курсору.
  const ids = new Set();
  const first = await db.query(`select id, "createdAt" from (
      select id, "createdAt" from "Comment" where "leadId"=$1
      union all select id, "createdAt" from "LeadEvent" where "leadId"=$1 and ${VISIBLE_EV}) x
    order by "createdAt" desc, id desc limit 50`, [fl.id]);
  first.rows.forEach((x) => ids.add(x.id));
  let cur = first.rows[first.rows.length - 1];
  let cursor = { createdAt: new Date(cur.createdAt).toISOString(), id: cur.id };
  let pages = 0, more = true, dup = 0, okAll = true;
  while (more && pages < 10) {
    r = await action('loadMoreFeed', [fl.id, cursor], { cookie: MGR2f, path: '/leads/' + fl.id });
    if (!r.data?.ok) { okAll = false; break; }
    for (const it of r.data.items) { if (ids.has(it.id)) dup++; ids.add(it.id); }
    more = r.data.hasMore;
    const last = r.data.items[r.data.items.length - 1];
    if (last) cursor = { createdAt: last.createdAt, id: last.id };
    pages++;
  }
  check('«Показать ещё» догружает все записи без пропусков и повторов', okAll && ids.size === total && dup === 0 && !more, `${ids.size}/${total}, повторов ${dup}`);
  check('скрытые записи (правки полей) не попадают ни на одну страницу, видимые — все', ![...ids].some((x) => x.startsWith('zhid')) && [...ids].filter((x) => x.startsWith('zvis')).length === 5);
  r = await action('loadMoreFeed', [fl.id, cursor], { cookie: MGR1f, path: '/leads/' + fl.id });
  check('чужой менеджер не листает ленту', r.data?.ok === false && r.data.error === 'Нет доступа к этому лиду', JSON.stringify(r.data));
  r = await action('loadMoreFeed', [fl.id, { createdAt: 'не дата', id: 'x' }], { cookie: MGR2f, path: '/leads/' + fl.id });
  check('некорректный курсор — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  await db.query(`delete from "Comment" where id like 'zfeed%'`);
  await db.query(`delete from "LeadEvent" where id like 'zhid%' or id like 'zvis%'`);

  const cols = (await db.query(`select column_name from information_schema.columns where table_name='Lead'`)).rows.map((x) => x.column_name);
  check('устаревших колонок лида нет', !['stage', 'dealAmount', 'route', 'cargoType', 'budget'].some((c) => cols.includes(c)), cols.join(','));
  const nullable = (await db.query(`select is_nullable from information_schema.columns where table_name='Lead' and column_name='stageId'`)).rows[0]?.is_nullable;
  // С 0.19.1 у лида в отказе нет этапа (и менеджера) — колонка необязательна;
  // у лидов не в отказе этап есть всегда.
  check('этап лида необязателен только для отказов (0.19.1)', nullable === 'YES'
    && (await db.query(`select count(*)::int n from "Lead" where "refusedAt" is null and ("stageId" is null or "assignedManagerId" is null)`)).rows[0].n === 0, nullable);
  r = await action('createLead', [{ company: 'ООО «Проверка C»', phone: '+7 999 000-00-00' }], { cookie: MGR2f });
  const lead = r.data?.lead;
  check('лид без устаревших полей в ответе', r.data?.ok === true && lead && !('dealAmount' in lead) && !('route' in lead) && !('budget' in lead) && !!lead.stage?.id, JSON.stringify(r.data));
}

// Страница 404 на русском
const nf = await fetch(BASE + '/leads/no-such-lead', { headers: { Cookie: ADMIN } });
const nfHtml = await nf.text();
check('несуществующий лид — 404 «Страница не найдена»', nf.status === 404 && nfHtml.includes('Страница не найдена'), nf.status);

// 0.15.6: черновик формы «Новая заявка», «Очистить форму», закрытие только
// кнопкой, сообщение «Сайт обновился…» для страниц старой версии.
// (Логика черновика — в tests/unit/order-draft.test.ts.)
console.log('\n▶ 0.15.6: черновик новой заявки и устаревшая страница');
{
  const stale = await fetch(BASE + '/orders', {
    method: 'POST',
    headers: { 'Next-Action': '00'.repeat(20) + 'ab', 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'text/x-component', Cookie: ADMIN },
    body: '[]',
  });
  check('неизвестное действие (страница старой версии) — 404 + x-nextjs-action-not-found', stale.status === 404 && stale.headers.get('x-nextjs-action-not-found') === '1', `${stale.status} ${stale.headers.get('x-nextjs-action-not-found')}`);
  const STATIC = path.resolve(APP, '../../static/chunks');
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
  walk(STATIC);
  const form = files.map((f) => fs.readFileSync(f, 'utf8')).find((t) => t.includes('detroid:order-draft:')) ?? '';
  check('форма новой заявки: черновик, «Восстановлен черновик», «Очистить форму» с подтверждением', form.includes('Восстановлен черновик от') && form.includes('Очистить форму') && form.includes('Очистить все поля?') && form.includes('data-order-clear') && form.includes('3e5'));
  // С 0.16.4 запрет закрытия — в общем DialogContent (ui/dialog.tsx), он встраивается в чанк страницы.
  const DLG = /onInteractOutside:(\w+)=>\{null==\w+\|\|\w+\(\1\),\1\.preventDefault\(\)\},onEscapeKeyDown:(\w+)=>\{null==\w+\|\|\w+\(\2\),\2\.preventDefault\(\)\}/;
  const texts = files.map((f) => fs.readFileSync(f, 'utf8'));
  // Общий DialogContent webpack может вынести в отдельный чанк (0.19.1), поэтому:
  // запрет есть в собранном коде + окно с этим заголовком (исходник) берёт общий
  // DialogContent и не переопределяет onInteractOutside / onEscapeKeyDown.
  const dlgBuilt = texts.some((t) => DLG.test(t));
  const SRC = path.resolve(APP, '../../../src');
  const srcFiles = [];
  const walkSrc = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walkSrc(p); else if (p.endsWith('.tsx')) srcFiles.push([p, fs.readFileSync(p, 'utf8')]); } };
  walkSrc(SRC);
  const usesSharedDialog = (needle) => {
    const hit = srcFiles.filter(([, t]) => t.includes(needle));
    return hit.some(([, t]) => t.includes('from "@/components/ui/dialog"') && t.includes('<DialogContent')) && !hit.some(([, t]) => /onInteractOutside|onEscapeKeyDown/.test(t));
  };
  check('окно «Новая заявка» не закрывается кликом мимо и по Esc', dlgBuilt && usesSharedDialog('Очистить форму'));
  // 0.16.4: все окна закрываются только кнопкой «×» / «Отмена» (0.19.1: и «В отказ»).
  for (const title of ['Создать лида', 'Удалить этап', 'Новый пользователь', 'Редактировать пользователя', 'Новый пароль', 'Отключить доступ?', 'Включить доступ?', 'Удалить сотрудника?', '<DialogTitle>В отказ</DialogTitle>']) {
    check(`0.16.4: окно «${title.replace(/<[^>]+>/g, '')}» не закрывается кликом мимо и по Esc`, dlgBuilt && usesSharedDialog(title));
  }
  check('0.16.4: просмотрщик картинок/PDF по-прежнему закрывается по Esc', texts.some((t) => t.includes('data-image-viewer') && /"Escape"===\w+\.key/.test(t)));
  check('«Сайт обновился — обновите страницу (F5)…» в клиентском коде', files.some((f) => fs.readFileSync(f, 'utf8').includes('Сайт обновился — обновите страницу (F5) и повторите.')) && form.includes('Введённые данные сохранятся.'));
}

// 0.17.0: «Звонки» — лиды с датой следующего звонка по группам, счётчик в
// меню (сегодня + просрочено), быстрый перенос и «Снять» (через updateLead).
console.log('\n▶ 0.17.0: «Звонки»');
{
  const mskToday = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
  const plus = (n) => { const d = new Date(mskToday + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const mk = async (email, name) => {
    const res = await action('createUser', [{ name, email, password: 'CallsPass123', role: 'MANAGER' }], { cookie: ADMIN, path: '/users' });
    return { ok: res.data?.ok === true, cookie: (await login(email, 'CallsPass123')).cookie, id: await userId(email) };
  };
  const A = await mk('calls-a@detroid.ru', 'Анна Звонкова');
  const B = await mk('calls-b@detroid.ru', 'Борис Звонарёв');
  const C = await mk('calls-c@detroid.ru', 'Вера Беззвонкова');
  check('созданы менеджеры для «Звонков»', A.ok && B.ok && C.ok && !!A.cookie && !!B.cookie && !!C.cookie);
  const lead = async (cookie, company, nextCallDate, extra = {}) =>
    (await action('createLead', [{ company, phone: '+7 900 555-00-11', nextCallDate, ...extra }], { cookie })).data?.lead;
  const late = await lead(A.cookie, 'Звонок Просрочен', plus(-3), { contactName: 'Ольга Опоздалова', priority: 2 });
  const today = await lead(A.cookie, 'Звонок Сегодня', mskToday);
  const tomorrow = await lead(A.cookie, 'Звонок Завтра', plus(1));
  const later = await lead(A.cookie, 'Звонок Позже', plus(30));
  const none = await lead(A.cookie, 'Звонок Без Даты', null);
  const foreign = await lead(B.cookie, 'Звонок Чужой', mskToday);
  check('лиды с датами звонков созданы', [late, today, tomorrow, later, none, foreign].every((l) => l?.id));

  let p = await page('/calls', A.cookie);
  check('/calls открывается у менеджера', p.status === 200 && p.html.includes('>Звонки</h1>'), p.status);
  check('менеджер видит свои звонки, не видит чужие и лиды без даты',
    ['Звонок Просрочен', 'Звонок Сегодня', 'Звонок Завтра', 'Звонок Позже'].every((t) => p.html.includes(t))
      && !p.html.includes('Звонок Чужой') && !p.html.includes('Звонок Без Даты'));
  const groupsOrder = [...p.html.matchAll(/data-call-group="(\w+)"/g)].map((m) => m[1]);
  check('группы по порядку: просрочено → сегодня → завтра → позже', JSON.stringify(groupsOrder.filter((g) => g !== 'week')) === JSON.stringify(['overdue', 'today', 'tomorrow', 'later']), JSON.stringify(groupsOrder));
  check('подписи групп', ['Просрочено', 'Сегодня', 'Завтра', 'Позже'].every((t) => p.html.includes(t)));
  check('«просрочен на 3 дня», контакт и ссылка на лид', p.html.includes('просрочен на <!-- -->3 дня') && p.html.includes('Ольга Опоздалова') && p.html.includes(`href="/leads/${late.id}"`), (p.html.match(/просрочен на.{0,30}/) || [''])[0]);
  check('кнопки «Завтра», «+3 дня», «+неделя», дата и «Снять»', ['data-call-shift="1"', 'data-call-shift="3"', 'data-call-shift="7"', 'data-call-clear', 'aria-label="Дата следующего звонка"'].every((t) => p.html.includes(t)));
  check('у менеджера нет колонки «Менеджер» и фильтра', !p.html.includes('data-call-manager') && !p.html.includes('id="manager-filter"'));
  check('телефон — ссылка tel:', p.html.includes('href="tel:+79005550011"'));
  p = await page('/calls?manager=' + B.id, A.cookie);
  check('менеджер не видит чужие звонки через ?manager=', p.status === 200 && !p.html.includes('Звонок Чужой') && p.html.includes('Звонок Сегодня'));

  const badge = (html) => { const m = html.match(/data-nav-badge="\/calls"[^>]*>(\d+\+?)</); return m ? m[1] : null; };
  p = await page('/leads', A.cookie + '; sidebar_state=open');
  check('пункт меню «Звонки» ведёт на /calls', p.html.includes('href="/calls"') && p.html.includes('Звонки'));
  check('счётчик у «Звонков»: сегодня + просрочено (2)', badge(p.html) === '2', badge(p.html));
  p = await page('/orders', A.cookie);
  check('счётчик и в узком меню, на любой странице', badge(p.html) === '2', badge(p.html));
  check('у чужого менеджера свой счётчик (1)', badge((await page('/leads', B.cookie)).html) === '1');
  const adminDue = Number((await db.query(`select count(*) from "Lead" where "nextCallDate" <= $1::date`, [mskToday])).rows[0].count);
  check(`у Admin счётчик по всем лидам (${adminDue})`, badge((await page('/leads', ADMIN)).html) === (adminDue > 99 ? '99+' : String(adminDue)), `${badge((await page('/leads', ADMIN)).html)} vs ${adminDue}`);

  p = await page('/calls', C.cookie);
  check('без звонков — пустой экран и нет счётчика', p.status === 200 && p.html.includes('data-calls-empty') && p.html.includes('Запланированных звонков нет') && badge(p.html) === null);

  p = await page('/calls', ADMIN);
  check('Admin видит звонки всех менеджеров, колонку «Менеджер» и фильтр',
    p.html.includes('Звонок Чужой') && p.html.includes('Звонок Сегодня') && p.html.includes('data-call-manager') && p.html.includes('Борис Звонарёв') && p.html.includes('id="manager-filter"'));
  p = await page('/calls?manager=' + B.id, ADMIN);
  check('Admin с фильтром — только звонки менеджера', p.html.includes('Звонок Чужой') && !p.html.includes('Звонок Сегодня'));

  // Перенос и «Снять» — тот же updateLead (права, без записи в историю, как на странице лида).
  const evBefore = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [late.id])).rows[0].count);
  r = await action('updateLead', [{ id: late.id, nextCallDate: plus(1) }], { cookie: A.cookie, path: '/calls' });
  const lateDb = (await db.query(`select to_char("nextCallDate", 'YYYY-MM-DD') d from "Lead" where id=$1`, [late.id])).rows[0];
  check('«Завтра»: просроченный звонок перенесён', r.data?.ok === true && lateDb.d === plus(1), JSON.stringify(r.data) + lateDb?.d);
  check('перенос не пишется в историю лида (как правка даты на странице лида)', Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [late.id])).rows[0].count) === evBefore);
  p = await page('/calls', A.cookie);
  check('после переноса: группы «Просрочено» нет, счётчик 1', !p.html.includes('data-call-group="overdue"') && badge(p.html) === '1', badge(p.html));
  r = await action('updateLead', [{ id: today.id, nextCallDate: null }], { cookie: A.cookie, path: '/calls' });
  p = await page('/calls', A.cookie);
  check('«Снять»: звонок исчез из списка, счётчика нет', r.data?.ok === true && !p.html.includes('Звонок Сегодня') && badge(p.html) === null, badge(p.html));
  r = await action('updateLead', [{ id: tomorrow.id, nextCallDate: plus(3) }], { cookie: B.cookie, path: '/calls' });
  check('чужой звонок перенести нельзя', r.data?.ok === false && /доступ/i.test(r.data.error ?? ''), JSON.stringify(r.data));
  r = await action('updateLead', [{ id: tomorrow.id, nextCallDate: '0002-12-10' }], { cookie: A.cookie, path: '/calls' });
  check('некорректная дата — ошибка', r.data?.ok === false && /некорректная дата/.test(r.data.error ?? ''), JSON.stringify(r.data));

  const STATIC = path.resolve(APP, '../../static/chunks');
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, e.name); if (e.isDirectory()) walk(q); else if (q.endsWith('.js')) files.push(q); } };
  walk(STATIC);
  check('поиск в шапке на «Звонках»', files.some((f) => fs.readFileSync(f, 'utf8').includes('Поиск звонков')));
}

// 0.17.1: «Аналитика → По менеджерам» (только Admin). Заявки и лиды — за
// текущим менеджером клиента; маржа — «по месяцам»; «Итого» = итог периода.
console.log('\n▶ 0.17.1: «Аналитика → По менеджерам»');
{
  const rowOf = (html, id) => { const i = html.indexOf(`data-manager-row="${id}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</tr>', i)); };
  const cell = (html, attr) => { const m = html.match(new RegExp(`${attr}(?:="[^"]*")?>([^<]*)`)); return m ? m[1] : null; };
  const money = (kop) => `${kopText(kop)}`;
  const curMonth = mskMonth(new Date());
  let p = await page('/analytics', ADMIN);
  check('Admin: таблица «По менеджерам» под итогами по месяцам', p.status === 200 && p.html.includes('data-manager-stats') && p.html.includes('По менеджерам') && p.html.indexOf('data-monthly-table') < p.html.indexOf('data-manager-table'));
  check('по умолчанию — текущий месяц, есть «За всё время»', new RegExp(`<option value="${curMonth}" selected=""`).test(p.html) && p.html.includes('<option value="all">За всё время</option>'), (p.html.match(/id="period-filter"[^]*?<\/select>/) || [''])[0].slice(0, 300));
  check('подпись про копейки', p.html.includes('может отличаться от «Итого» на копейки'));
  const A = await userId('calls-a@detroid.ru');
  const C = await userId('calls-c@detroid.ru');
  check('новые лиды за текущий месяц (у менеджера «Звонков» — 5)', cell(rowOf(p.html, A), 'data-m-leads') === '5', rowOf(p.html, A).slice(0, 300));
  check('активный менеджер без данных — строка с нулями', cell(rowOf(p.html, C), 'data-m-count') === '0' && cell(rowOf(p.html, C), 'data-m-leads') === '0');
  check('у менеджера (не Admin) таблицы нет', !(await page('/analytics?period=all', (await login('calls-a@detroid.ru', 'CallsPass123')).cookie)).html.includes('data-manager-stats'));

  // За всё время: каждая строка = расчёт по БД; «Итого» = итог таблицы месяцев (без фильтра).
  p = await page('/analytics?period=all', ADMIN);
  check('«За всё время» выбрано', p.html.includes('<option value="all" selected="">За всё время</option>'));
  const owners = (await db.query(`select distinct l."assignedManagerId" id from "Order" o join "Lead" l on l.id=o."leadId"`)).rows.map((x) => x.id);
  let okRows = owners.length > 0;
  const bad = [];
  for (const id of owners) {
    const exp = await marginByMonthFromDb(`l."assignedManagerId"=$1`, [id]);
    const cnt = Number((await db.query(`select count(*) from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1`, [id])).rows[0].count);
    const leads = Number((await db.query(`select count(*) from "Lead" where "assignedManagerId"=$1`, [id])).rows[0].count);
    const row = rowOf(p.html, id);
    const ok = cell(row, 'data-m-margin') === money(exp.total) && cell(row, 'data-m-count') === String(cnt) && cell(row, 'data-m-leads') === String(leads);
    if (!ok) { okRows = false; bad.push(`${id}: ${cell(row, 'data-m-margin')} vs ${money(exp.total)}, ${cell(row, 'data-m-count')} vs ${cnt}, ${cell(row, 'data-m-leads')} vs ${leads}`); }
  }
  check(`за всё время: заявки, маржа («по месяцам») и лиды каждого менеджера (${owners.length}) — как в БД`, okRows, bad.join('; '));
  const all = await marginByMonthFromDb('true', []);
  check('за всё время: «Итого» маржи = итог таблицы месяцев', cell(p.html, 'data-mt-margin') === money(all.total) && cell(p.html, 'data-total-margin') === money(all.total), `${cell(p.html, 'data-mt-margin')} / ${cell(p.html, 'data-total-margin')} / ${money(all.total)}`);
  const totalOrders = Number((await db.query('select count(*) from "Order"')).rows[0].count);
  check('за всё время: «Итого» заявок и лидов', cell(p.html, 'data-mt-count') === String(totalOrders) && cell(p.html, 'data-mt-leads') === (await db.query('select count(*) from "Lead"')).rows[0].count);

  // Месяц с наибольшим числом заявок: «Итого» = строка этого месяца в таблице месяцев.
  const top = (await db.query(`select to_char(o."createdAt" at time zone 'Europe/Moscow', 'YYYY-MM') m, count(*) c from "Order" o group by 1 order by 2 desc, 1 desc limit 1`)).rows[0];
  p = await page('/analytics?period=' + top.m, ADMIN);
  const monthRow = (() => { const i = p.html.indexOf(`data-month-row="${top.m}"`); return p.html.slice(i, p.html.indexOf('</tr>', i)); })();
  check(`месяц ${top.m}: «Итого» маржи = строка месяца в таблице выше (${money(all.byMonth.get(top.m))})`,
    cell(p.html, 'data-mt-margin') === money(all.byMonth.get(top.m)) && cell(monthRow, 'data-month-margin') === money(all.byMonth.get(top.m)) && cell(p.html, 'data-mt-count') === top.c,
    `${cell(p.html, 'data-mt-margin')} / ${cell(monthRow, 'data-month-margin')}`);
  const someOwner = (await db.query(`select l."assignedManagerId" id from "Order" o join "Lead" l on l.id=o."leadId" where to_char(o."createdAt" at time zone 'Europe/Moscow', 'YYYY-MM')=$1 limit 1`, [top.m])).rows[0].id;
  const ownerMonth = (await marginByMonthFromDb(`l."assignedManagerId"=$1`, [someOwner])).byMonth.get(top.m) ?? 0n;
  check('месяц: маржа менеджера за месяц — как в БД', cell(rowOf(p.html, someOwner), 'data-m-margin') === money(ownerMonth), `${cell(rowOf(p.html, someOwner), 'data-m-margin')} vs ${money(ownerMonth)}`);
  check('клик по менеджеру — его «Заявки» за месяц', rowOf(p.html, someOwner).includes(`href="/orders?manager=${someOwner}&amp;month=${top.m}"`));
  p = await page('/analytics?period=2026-13', ADMIN);
  check('некорректный период — текущий месяц', p.status === 200 && new RegExp(`<option value="${curMonth}" selected=""`).test(p.html));
  p = await page('/analytics?period=2020-05', ADMIN);
  check('месяц без данных — в списке, нули в «Итого»', p.html.includes('<option value="2020-05" selected="">') && cell(p.html, 'data-mt-count') === '0');
}

console.log('\n▶ 0.17.2: «Перевозчики»');
{
  const { execFileSync } = await import('node:child_process');
  const APP_ROOT = path.resolve(APP, '../../..');
  const prepare = () => execFileSync('npx', ['tsx', 'prisma/prepare-db.ts'], { cwd: APP_ROOT, env: { ...process.env }, encoding: 'utf8', timeout: 180_000 });
  const carriers = async () => (await db.query('select id, name, "nameKey", inn, contact, email from "Carrier" order by name')).rows;
  const byInn = async (inn) => (await db.query('select * from "Carrier" where inn=$1', [inn])).rows;
  const byKey = async (key) => (await db.query('select * from "Carrier" where "nameKey"=$1', [key])).rows;

  // Первичное заполнение (prepare-db, шаг 8): таблицы нет → создаётся и заполняется из заявок.
  await db.query('drop table "Carrier"');
  const log1 = prepare();
  const list = await carriers();
  const m = log1.match(/справочник перевозчиков создан; добавлено из заявок — (\d+)/);
  check('prepare-db: справочник создан и заполнен из заявок', !!m && Number(m[1]) === list.length && list.length > 0, log1.trim());
  const inns = (await db.query(`select distinct regexp_replace("carrierInn", '\\s', '', 'g') inn from "Order" where "carrierInn" ~ '^\\s*(\\d{10}|\\d{12})\\s*$' and coalesce(btrim("carrierName"), '') <> ''`)).rows.map((x) => x.inn);
  check(`каждый ИНН из заявок — ровно одна запись (${inns.length})`, inns.length > 0 && inns.every((i) => list.filter((c) => c.inn === i).length === 1));
  const magLast = (await db.query(`select "carrierName" n from "Order" where "carrierInn"='7701234567' and coalesce(btrim("carrierName"), '') <> '' order by "createdAt" desc limit 1`)).rows[0];
  const mag = list.find((c) => c.inn === '7701234567');
  check('название — из самой свежей заявки с этим ИНН', !!mag && mag.name === magLast.n.replace(/\s+/g, ' ').trim(), JSON.stringify(mag));
  const keys = list.map((c) => (c.inn ?? '') + '|' + c.nameKey);
  check('без повторов (ИНН + название)', new Set(keys).size === keys.length);
  check('заявки без ИНН — по названию (ИП Петров А. А. из сида)', list.some((c) => c.nameKey === 'ип петров а. а.' && !c.inn));
  const log2 = prepare();
  check('повторный запуск prepare-db — справочник не трогает', /изменений не требуется/.test(log2) && (await carriers()).length === list.length, log2.trim());
  await db.query('delete from "Carrier" where id=$1', [mag.id]);
  prepare();
  check('удалённый перевозчик после перезапуска не возвращается', (await byInn('7701234567')).length === 0);

  // Раздел, меню, поиск в шапке.
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  let p = await page('/carriers?view=list', A.cookie);
  check('/carriers?view=list у менеджера — общий справочник', p.status === 200 && p.html.includes('data-carriers') && list.every((c) => p.html.includes(`data-carrier-row="${c.id}"`) || c.id === mag.id));
  check('колонки: перевозчик, ИНН, контакт, e-mail, заявок, последняя заявка',
    ['Перевозчик</th>', 'ИНН</th>', 'Контакт</th>', 'E-mail</th>', 'Заявок</th>', 'Последняя заявка</th>'].every((t) => p.html.includes(t)));
  check('пункт меню «Перевозчики»', p.html.includes('href="/carriers"') && p.html.includes('Перевозчики'));
  check('поиск в шапке ищет перевозчиков', p.html.includes('Поиск: перевозчик, ИНН, город…'));
  check('/carriers без входа — на вход', [302, 303, 307].includes((await page('/carriers')).status));
  const petrov = list.find((c) => c.nameKey === 'ип петров а. а.');
  const petrovOrders = (await db.query(`select count(*)::int n, max("createdAt") t from "Order" where coalesce("carrierInn", '') = '' and lower(btrim("carrierName"))=lower('ИП Петров А. А.')`)).rows[0];
  const prow = (() => { const i = p.html.indexOf(`data-carrier-row="${petrov.id}"`); return p.html.slice(i, p.html.indexOf('</tr>', i)); })();
  check(`«Заявок» и «Последняя заявка» — по всем заявкам (${petrovOrders.n})`,
    prow.includes(`data-c-count="">${petrovOrders.n}<`) || new RegExp(`data-c-count[^>]*>${petrovOrders.n}<`).test(prow), prow.slice(0, 400));
  check('дата последней заявки (МСК)', prow.includes(new Date(petrovOrders.t).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric' })));

  // Действия справочника: любой добавляет, правит, удаляет (В1); проверки полей.
  let r = await action('createCarrier', [{ name: '  ООО  «Северный путь» ', inn: '7712 345 678', contact: 'Ирина, +7 900 000-00-01', email: 'Sever@Mail.RU' }], { cookie: A.cookie, path: '/carriers' });
  check('добавить перевозчика (менеджер)', r.data?.ok === true, JSON.stringify(r.data));
  const sever = (await byInn('7712345678'))[0];
  check('название без лишних пробелов, ИНН без пробелов, e-mail в нижнем регистре', sever?.name === 'ООО «Северный путь»' && sever?.email === 'sever@mail.ru' && sever?.nameKey === 'ооо северный путь', JSON.stringify(sever));
  r = await action('createCarrier', [{ name: 'Другое имя', inn: '7712345678', contact: '', email: '' }], { cookie: B.cookie, path: '/carriers' });
  check('тот же ИНН — ошибка', r.data?.error === 'Перевозчик с ИНН 7712345678 уже есть в справочнике — «ООО «Северный путь»»', JSON.stringify(r.data));
  r = await action('createCarrier', [{ name: 'Без ИНН Тест', inn: '', contact: '', email: '' }], { cookie: B.cookie, path: '/carriers' });
  const r2 = await action('createCarrier', [{ name: 'без инн  тест', inn: '', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' });
  check('без ИНН то же название — ошибка', r.data?.ok === true && r2.data?.error === 'Перевозчик «Без ИНН Тест» без ИНН уже есть в справочнике', JSON.stringify(r2.data));
  check('пустое название — ошибка', (await action('createCarrier', [{ name: '  ', inn: '', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' })).data?.error === 'Укажите название перевозчика');
  check('неверный ИНН — ошибка', (await action('createCarrier', [{ name: 'Х', inn: '123', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' })).data?.error === 'ИНН перевозчика — 10 или 12 цифр');
  check('неверный e-mail — ошибка', (await action('createCarrier', [{ name: 'Х', inn: '', contact: '', email: 'нет' }], { cookie: A.cookie, path: '/carriers' })).data?.error === 'Некорректный e-mail перевозчика');
  r = await action('createCarrier', [{ name: 'Аноним Без Входа', inn: '', contact: '', email: '' }], { path: '/carriers' });
  check('без входа — отказ', r.data?.ok !== true && (await byKey('аноним без входа')).length === 0, `${r.status} ${JSON.stringify(r.data)}`);
  r = await action('updateCarrier', [sever.id, { name: 'ООО «Северный путь+»', inn: '7712345678', contact: 'Ирина', email: '' }], { cookie: B.cookie, path: '/carriers' });
  const sever2 = (await byInn('7712345678'))[0];
  check('изменить чужого перевозчика (другой менеджер)', r.data?.ok === true && sever2.name === 'ООО «Северный путь+»' && sever2.contact === 'Ирина' && sever2.email === null, JSON.stringify(r.data));
  const noInn = (await byKey('без инн тест'))[0];
  r = await action('updateCarrier', [noInn.id, { name: 'Без ИНН Тест', inn: '7712345678', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' });
  check('изменить: ИНН другого перевозчика — ошибка', r.data?.error?.startsWith('Перевозчик с ИНН 7712345678 уже есть'), JSON.stringify(r.data));
  r = await action('deleteCarrier', [noInn.id], { cookie: B.cookie, path: '/carriers' });
  check('удалить (любой)', r.data?.ok === true && (await byKey('без инн тест')).length === 0);
  check('удалить ещё раз — «не найден»', (await action('deleteCarrier', [noInn.id], { cookie: A.cookie, path: '/carriers' })).data?.error === 'Перевозчик не найден — возможно, его уже удалили');
  r = await action('listCarrierOptions', [], { cookie: A.cookie, path: '/orders' });
  check('подсказки формы заявки: весь справочник', r.data?.ok === true && r.data.carriers.length === (await carriers()).length && r.data.carriers.some((c) => c.inn === '7712345678' && c.contact === 'Ирина'), JSON.stringify(r.data).slice(0, 200));
  r = await action('listCarrierOptions', [], { path: '/orders' });
  check('подсказки без входа — отказ', r.data?.ok !== true && !r.raw.includes('7712345678'), `${r.status} ${JSON.stringify(r.data)}`);

  // Автодобавление (Б1) при сохранении заявки; заявка хранит свою копию.
  const aId = await userId('calls-a@detroid.ru');
  const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0].id;
  const base = { status: 'NEW', loadingStops: [{ city: 'Москва' }], unloadingStops: [{ city: 'Тула' }], clientRate: null, carrierRate: null };
  const before = (await carriers()).length;
  let o = await action('createOrder', [leadA, { ...base, carrierName: 'ООО «Новый Ветер»', carrierInn: '500100732259', carrierContact: 'Глеб', carrierEmail: 'veter@ya.ru' }], { cookie: A.cookie, path: '/orders' });
  const veter = (await byInn('500100732259'))[0];
  check('новая заявка с новым перевозчиком — он в справочнике', o.data?.ok === true && veter?.name === 'ООО «Новый Ветер»' && veter.contact === 'Глеб' && veter.email === 'veter@ya.ru', JSON.stringify(o.data).slice(0, 200));
  o = await action('createOrder', [leadA, { ...base, carrierName: 'Ветер (другое написание)', carrierInn: '500100732259', carrierContact: 'Кто-то', carrierEmail: null }], { cookie: A.cookie, path: '/orders' });
  const veter2 = await byInn('500100732259');
  check('тот же ИНН — новой записи нет, справочник не перезаписан', o.data?.ok === true && veter2.length === 1 && veter2[0].name === 'ООО «Новый Ветер»' && veter2[0].contact === 'Глеб');
  const ord = o.data.order;
  check('…а в заявке — её данные', ord.carrierName === 'Ветер (другое написание)' && ord.carrierContact === 'Кто-то');
  o = await action('createOrder', [leadA, { ...base, carrierName: null }], { cookie: A.cookie, path: '/orders' });
  check('заявка без перевозчика — справочник не меняется', o.data?.ok === true && (await carriers()).length === before + 1);
  const blank = o.data.order;
  // Страница заявки сохраняет поля по одному — без дублей.
  await action('updateOrder', [blank.id, { carrierName: 'ИП  Поля Пошагово' }], { cookie: A.cookie, path: '/orders' });
  let step = await byKey('ип поля пошагово');
  check('страница заявки: название — запись без ИНН', step.length === 1 && step[0].inn === null && step[0].name === 'ИП Поля Пошагово', JSON.stringify(step));
  await action('updateOrder', [blank.id, { carrierInn: '7707083893' }], { cookie: A.cookie, path: '/orders' });
  await action('updateOrder', [blank.id, { carrierContact: 'Поля, +7 900 1' }], { cookie: A.cookie, path: '/orders' });
  step = await byKey('ип поля пошагово');
  check('…затем ИНН и контакт — дописаны в ту же запись (без дубля)', step.length === 1 && step[0].inn === '7707083893' && step[0].contact === 'Поля, +7 900 1', JSON.stringify(step));
  await action('updateOrder', [blank.id, { carrierContact: 'Другой контакт' }], { cookie: A.cookie, path: '/orders' });
  check('…заполненное поле справочника не перезаписывается', (await byKey('ип поля пошагово'))[0].contact === 'Поля, +7 900 1');
  // Выбор из подсказок — четыре поля одним сохранением.
  o = await action('updateOrder', [blank.id, { carrierName: sever2.name, carrierInn: sever2.inn, carrierContact: sever2.contact, carrierEmail: null }], { cookie: A.cookie, path: '/orders' });
  check('выбор из справочника — 4 поля одним сохранением', o.data?.ok === true && o.data.order.carrierName === 'ООО «Северный путь+»' && o.data.order.carrierInn === '7712345678' && o.data.order.carrierContact === 'Ирина' && (await byInn('7712345678')).length === 1);
  // Правка и удаление в справочнике заявку не меняют.
  await action('updateCarrier', [sever2.id, { name: 'ООО «Переименован»', inn: '7712345678', contact: 'Новый', email: 'x@y.ru' }], { cookie: B.cookie, path: '/carriers' });
  await action('deleteCarrier', [sever2.id], { cookie: B.cookie, path: '/carriers' });
  const kept = (await db.query('select "carrierName", "carrierInn", "carrierContact" from "Order" where id=$1', [blank.id])).rows[0];
  check('правка и удаление перевозчика заявку не меняют', kept.carrierName === 'ООО «Северный путь+»' && kept.carrierInn === '7712345678' && kept.carrierContact === 'Ирина', JSON.stringify(kept));
  o = await action('copyOrder', [blank.id], { cookie: A.cookie, path: '/orders' });
  check('копия заявки с удалённым перевозчиком — он снова в справочнике', o.data?.ok === true && (await byInn('7712345678'))[0]?.name === 'ООО «Северный путь+»');
  p = await page('/carriers?view=list', B.cookie);
  const vrow = (() => { const i = p.html.indexOf(`data-carrier-row="${veter.id}"`); return p.html.slice(i, p.html.indexOf('</tr>', i)); })();
  check('«Заявок» у нового перевозчика — 2 (по ИНН, разные названия)', new RegExp(`data-c-count[^>]*>2<`).test(vrow), vrow.slice(0, 300));
  p = await page(`/orders/${ord.number}`, A.cookie);
  check('страница заявки: поля перевозчика на месте', p.status === 200 && p.html.includes('data-field="carrierName"') && p.html.includes('data-field="carrierInn"') && p.html.includes('value="Ветер (другое написание)"'));
}

console.log('\n▶ 0.17.3: «Перевозчики → Направления», карточка перевозчика');
{
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  const aId = await userId('calls-a@detroid.ru');
  const bId = await userId('calls-b@detroid.ru');
  const leadA = (await db.query('select id, company from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
  const leadB = (await db.query('select id, company from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [bId])).rows[0];
  const mk = async (cookie, leadId, extra) => {
    const r = await action('createOrder', [leadId, { status: 'NEW', vehicleType: 'Тент', weightTons: 20, ...extra }], { cookie, path: '/orders' });
    if (!r.data?.ok) console.log('    createOrder:', JSON.stringify(r.data));
    return r.data?.order;
  };
  const N1 = { carrierName: 'ООО «Направление-1»', carrierInn: '7736207543' };
  const o1 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-01', clientRate: 123456, carrierRate: 85000, carrierVat: 'VAT22', loadingStops: [{ city: 'г. Смоукград' }], unloadingStops: [{ city: 'Тестополь' }] });
  const o2 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-10', carrierRate: 70000, carrierVat: 'NONE', loadingStops: [{ city: 'смоукград' }], unloadingStops: [{ city: 'ТЕСТОПОЛЬ' }] });
  const o3 = await mk(B.cookie, leadB.id, { carrierName: 'ИП Направленцев', createdAt: '2026-11-20', carrierRate: 95000, carrierVat: 'VAT22',
    loadingStops: [{ city: 'Смоукград' }, { city: 'Промежуточный' }], unloadingStops: [{ city: 'Серединка' }, { city: 'Тестополь' }] });
  const o4 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-15', carrierRate: null, loadingStops: [{ city: 'Смоукград' }], unloadingStops: [{ city: 'Тестополь' }] });
  const o5 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-25', carrierRate: 60000, carrierVat: 'VAT22', weightTons: 1.5, loadingStops: [{ city: 'Тестополь' }], unloadingStops: [{ city: 'Смоукград' }] });
  check('заявки для направлений созданы', [o1, o2, o3, o4, o5].every(Boolean));
  const rowOf = (html, attr, id) => { const i = html.indexOf(`${attr}="${id}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</tr>', i)); };
  const num = (row, attr) => (row.match(new RegExp(`${attr}(?:="[^"]*")?[^>]*>(\\d+)<`)) || [])[1];
  const K = (rub) => kopText(Math.round(rub * 100));
  // Города не из справочника — группа по названию (0.18.0: префикс «name:»).
  const DIR = 'name:смоукград→name:тестополь';
  const BACK = 'name:тестополь→name:смоукград';

  // Вкладка «Направления».
  let p = await page('/carriers?view=directions', A.cookie);
  check('/carriers?view=directions у менеджера', p.status === 200 && p.html.includes('data-directions'), p.status);
  check('вкладки «Направления | Перевозчики», активна «Направления»', /data-carriers-tab="directions"[^>]*aria-current="page"|aria-current="page"[^>]*data-carriers-tab="directions"/.test(p.html) && p.html.includes('href="/carriers?view=list"'));
  let row = rowOf(p.html, 'data-direction', DIR);
  check('направление: «г. Смоукград», «смоукград», «ТЕСТОПОЛЬ» — одно; через промежуточные — тоже', num(row, 'data-d-trips') === '3', row.slice(0, 300));
  check('перевозчиков на направлении — 2 (ИНН и без ИНН)', num(row, 'data-d-carriers') === '2');
  check('без заявки без ставки и обратного направления', !!rowOf(p.html, 'data-direction', BACK) && num(rowOf(p.html, 'data-direction', BACK), 'data-d-trips') === '1');
  check('название города без «г.» — как в самом свежем рейсе', row.includes('>Смоукград<') && !p.html.includes('г. Смоукград'));
  check('последняя ставка — самого свежего рейса (95 000, НДС 22%, без НДС 77 868,85)', row.includes(K(95000)) && row.includes('НДС 22%') && row.includes(K(77868.85)));
  check('мин – макс: с налогом и без НДС отдельно', row.includes(`${K(70000)} – ${K(95000)}`) && row.includes(`${K(69672.13)} – ${K(77868.85)}`), row.slice(0, 600));
  check('последний рейс — дата и перевозчик', row.includes('20.11.2026') && row.includes('ИП Направленцев'));
  check('клиента и ставки клиента на странице нет', !p.html.includes(leadA.company) && !p.html.includes(leadB.company) && !p.html.includes('123456') && !p.html.includes(K(123456)));
  check('направления видит и Admin', (await page('/carriers?view=directions', ADMIN)).html.includes(`data-direction="${DIR}"`));
  {
    const d0 = (await page('/carriers', A.cookie)).html;
    const order = [...d0.matchAll(/data-carriers-tab="(\w+)"/g)].map((m) => m[1]).join(',');
    check('0.19.4: вкладки по порядку «Направления» → «Перевозчики»', order === 'directions,list', order);
    check('0.19.4: /carriers открывает «Направления»', d0.includes(`data-direction="${DIR}"`)
      && /data-carriers-tab="directions"[^>]*aria-current="page"|aria-current="page"[^>]*data-carriers-tab="directions"/.test(d0)
      && /data-carriers-tab="directions"[^>]*href="\/carriers"/.test(d0) && /data-carriers-tab="list"[^>]*href="\/carriers\?view=list"/.test(d0));
    check('0.19.4: старый адрес ?view=directions — тоже «Направления»', (await page('/carriers?view=directions', A.cookie)).html.includes(`data-direction="${DIR}"`));
    const l0 = (await page('/carriers?view=list', A.cookie)).html;
    check('0.19.4: ?view=list — вкладка «Перевозчики» со списком', l0.includes('data-carrier-row=') && /data-carriers-tab="list"[^>]*aria-current="page"|aria-current="page"[^>]*data-carriers-tab="list"/.test(l0));
  }

  // Карточка перевозчика.
  const c1 = (await db.query(`select id from "Carrier" where inn='7736207543'`)).rows[0];
  const c3 = (await db.query(`select id from "Carrier" where "nameKey"='ип направленцев'`)).rows[0];
  p = await page('/carriers?view=list', B.cookie);
  check('название в списке — ссылка на карточку', p.html.includes(`href="/carriers/${c1.id}"`));
  p = await page(`/carriers/${c1.id}`, B.cookie);
  check('карточка перевозчика (другой менеджер)', p.status === 200 && p.html.includes(`data-carrier-card="${c1.id}"`) && p.html.includes('ООО «Направление-1»'), p.status);
  check('0.19.4: «← Перевозчики» в карточке ведёт на список', p.html.includes('href="/carriers?view=list"'));
  check('реквизиты: ИНН, «Заявок» — все заявки с ним (4)', p.html.includes('7736207543') && /data-req="count"[^]*?>4</.test(p.html));
  check('направления перевозчика: туда 2, обратно 1', num(rowOf(p.html, 'data-direction', DIR), 'data-d-trips') === '2' && num(rowOf(p.html, 'data-direction', BACK), 'data-d-trips') === '1');
  check('рейсы — только со ставкой (3), свежие сверху', [o5, o2, o1].every((o) => p.html.includes(`data-trip="${o.number}"`)) && !p.html.includes(`data-trip="${o4.number}"`)
    && p.html.indexOf(`data-trip="${o5.number}"`) < p.html.indexOf(`data-trip="${o2.number}"`) && p.html.indexOf(`data-trip="${o2.number}"`) < p.html.indexOf(`data-trip="${o1.number}"`));
  const t1 = rowOf(p.html, 'data-trip', o1.number);
  check('рейс: дата, кузов, вес, ставка с налогом и без НДС', t1.includes('01.11.2026') && t1.includes('Тент') && t1.includes('20 т') && t1.includes(K(85000)) && t1.includes('НДС 22%') && t1.includes(K(69672.13)), t1.slice(0, 500));
  check('вес с запятой (1,5 т); «Без НДС» — без вычета', rowOf(p.html, 'data-trip', o5.number).includes('1,5 т') && rowOf(p.html, 'data-trip', o2.number).includes('Без НДС') && rowOf(p.html, 'data-trip', o2.number).includes(`без НДС <!-- -->${K(70000)}`));
  check('чужая заявка — номер без ссылки', t1.includes(`№<!-- -->${o1.number}`) && !t1.includes(`href="/orders/${o1.number}"`), t1.slice(-300));
  check('клиента в карточке нет', !p.html.includes(leadA.company));
  p = await page(`/carriers/${c1.id}`, A.cookie);
  check('своя заявка — ссылка на неё', rowOf(p.html, 'data-trip', o1.number).includes(`href="/orders/${o1.number}"`));
  check('Admin — ссылки на все заявки', rowOf((await page(`/carriers/${c3.id}`, ADMIN)).html, 'data-trip', o3.number).includes(`href="/orders/${o3.number}"`));
  p = await page(`/carriers/${c3.id}`, A.cookie);
  check('промежуточные города — «через …»', rowOf(p.html, 'data-trip', o3.number).includes('через <!-- -->Промежуточный, Серединка'), rowOf(p.html, 'data-trip', o3.number).slice(0, 600));
  check('поиск в шапке на карточке — по рейсам', p.html.includes('Поиск рейсов: город, кузов, №…'));
  check('несуществующий перевозчик — 404', (await page('/carriers/nope-404', A.cookie)).status === 404);
  check('карточка без входа — на вход', [302, 303, 307].includes((await page(`/carriers/${c1.id}`)).status));
  p = await page(`/carriers/${(await db.query(`select id from "Carrier" where inn is null order by "createdAt" limit 1`)).rows[0].id}`, A.cookie);
  check('перевозчик без рейсов — пустая карточка с подсказкой', p.status === 200);

  // Удалили из справочника — рейсы остаются в «Направлениях» (без ссылки на карточку).
  await action('deleteCarrier', [c3.id], { cookie: A.cookie, path: '/carriers' });
  p = await page('/carriers?view=directions', A.cookie);
  check('удалённый перевозчик: рейсы в направлениях остаются', num(rowOf(p.html, 'data-direction', DIR), 'data-d-trips') === '3' && (await page(`/carriers/${c3.id}`, A.cookie)).status === 404);
}

console.log('\n▶ 0.18.0: справочник городов');
{
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  const aId = await userId('calls-a@detroid.ru');
  const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
  const city = async (name, region) => (await db.query(`select id from "City" where name=$1 and region is not distinct from $2`, [name, region])).rows[0]?.id;
  const MSK = await city('Москва', null);
  const KLEN = await city('Кировск', 'Ленинградская обл');
  const KMUR = await city('Кировск', 'Мурманская обл');
  const KOR = await city('Королёв', 'Московская обл');

  const counts = (await db.query(`select count(*)::int n, count(*) filter (where source='SEED')::int seed, count(distinct "fiasId")::int fias from "City"`)).rows[0];
  check('справочник: 1117 городов HFLabs, ФИАС уникален', counts.n === 1117 && counts.seed === 1117 && counts.fias === 1117, JSON.stringify(counts));
  check('Москва — без региона, с координатами; два Кировска', !!MSK && !!KLEN && !!KMUR && !!KOR
    && (await db.query(`select lat, lon from "City" where id=$1`, [MSK])).rows[0].lat > 55);
  const seedStops = (await db.query(`select count(*)::int n, count("cityId")::int linked from "OrderStop" s join "Order" o on o.id=s."orderId" where o.number <= 4`)).rows[0];
  check('seed: точки демо-заявок связаны со справочником', seedStops.n > 0 && seedStops.linked === seedStops.n, JSON.stringify(seedStops));

  let r = await action('listCityOptions', [], { cookie: B.cookie, path: '/orders' });
  const list = r.data?.cities ?? [];
  check('подсказки: весь справочник любому менеджеру, крупные первыми', r.data?.ok === true && list.length === 1117 && list[0].name === 'Москва' && list[1].name === 'Санкт-Петербург',
    JSON.stringify(list.slice(0, 2)));
  check('подсказка — название, регион, население, написания (без координат и ФИАС)', JSON.stringify(Object.keys(list.find((c) => c.id === KMUR) ?? {}).sort()) === JSON.stringify(['aliases', 'id', 'name', 'population', 'region'])
    && list.find((c) => c.id === KMUR).region === 'Мурманская обл');
  r = await action('listCityOptions', [], { path: '/orders' });
  check('подсказки без входа — нет', r.data?.ok !== true && !r.data?.cities);

  // Создание заявки: выбор из подсказок, однозначное название, ввод вручную.
  const mk = async (extra) => (await action('createOrder', [leadA.id, { status: 'NEW', ...extra }], { cookie: A.cookie, path: '/orders' })).data;
  r = await mk({ loadingStops: [{ city: '  г. москва ' }, { city: 'Кировск', cityId: KMUR }], unloadingStops: [{ city: 'Кировск' }, { city: 'Мой склад', cityId: 'nope-id' }] });
  const o1 = r?.order;
  const [l1, l2] = o1?.loadingStops ?? [];
  const [u1, u2] = o1?.unloadingStops ?? [];
  check('однозначное название связывается само, текст — как в справочнике', r?.ok === true && l1.city === 'Москва' && l1.cityId === MSK && l1.cityRegion === null, JSON.stringify(l1));
  check('выбранный из подсказок город: id и регион', l2?.city === 'Кировск' && l2.cityId === KMUR && l2.cityRegion === 'Мурманская обл', JSON.stringify(l2));
  check('неоднозначное название (два Кировска) без выбора — не из справочника', u1?.city === 'Кировск' && u1.cityId === null, JSON.stringify(u1));
  check('ввод вручную разрешён; несуществующий id не связывается', u2?.city === 'Мой склад' && u2.cityId === null, JSON.stringify(u2));
  r = await mk({ loadingStops: [{ city: 'Тула', cityId: 123 }], unloadingStops: [{ city: 'Тверь' }] });
  check('некорректный id города — ошибка', r?.ok === false && r.error === 'Некорректный город', JSON.stringify(r));

  // Правка точки на странице заявки.
  const up = async (stopId, patch, cookie = A.cookie) => (await action('updateOrderStop', [stopId, patch], { cookie, path: `/orders/${o1.number}` })).data;
  r = await up(u1.id, { city: 'КОРОЛЕВ' });
  check('правка: «КОРОЛЕВ» → «Королёв» из справочника', r?.ok === true && r.order.unloadingStops[0].city === 'Королёв' && r.order.unloadingStops[0].cityId === KOR
    && r.order.unloadingStops[0].cityRegion === 'Московская обл', JSON.stringify(r?.order?.unloadingStops?.[0] ?? r));
  r = await up(u1.id, { street: 'ул. Новая, 1' });
  check('правка улицы не сбрасывает город справочника', r?.order?.unloadingStops?.[0]?.cityId === KOR && r.order.unloadingStops[0].street === 'ул. Новая, 1');
  r = await up(u1.id, { city: 'Кировск', cityId: KLEN });
  check('выбор другого Кировска — другой город справочника', r?.order?.unloadingStops?.[0]?.cityId === KLEN && r.order.unloadingStops[0].cityRegion === 'Ленинградская обл');
  r = await up(u1.id, { cityId: KMUR });
  check('id города без названия — ошибка, точка не меняется', r?.ok === false && r.error === 'Некорректный город'
    && (await db.query(`select "cityId" from "OrderStop" where id=$1`, [u1.id])).rows[0].cityId === KLEN, JSON.stringify(r));
  r = await up(u1.id, { city: 'Склад у реки' });
  check('ввод вручную вместо города справочника — связь снимается', r?.order?.unloadingStops?.[0]?.city === 'Склад у реки' && r.order.unloadingStops[0].cityId === null);
  r = await up(l2.id, { city: null });
  check('очистка города — без города справочника', r?.ok === true && r.order.loadingStops[1].city === null && r.order.loadingStops[1].cityId === null);
  r = await up(l2.id, { city: 'Кировск', cityId: KMUR }, B.cookie);
  check('чужой менеджер не правит точку', r?.ok === false && r.error === 'Нет доступа к этой заявке', JSON.stringify(r));
  await up(l2.id, { city: 'Кировск', cityId: KMUR });

  // Страница заявки: регион у города справочника, отметка у введённого вручную.
  let p = await page(`/orders/${o1.number}`, A.cookie);
  const html = p.html.replace(/<script[\s\S]*?<\/script>/g, '');
  const pill = (field, n) => { const parts = html.split(`data-pill-field="${field}"`); return (parts[n] ?? '').slice(0, 1500); };
  check('страница: у города справочника — регион мелко', pill('LOADING-city', 2).includes('data-city-region') && pill('LOADING-city', 2).includes('Мурманская обл'), pill('LOADING-city', 2).slice(0, 600));
  check('страница: Москва — без региона и без отметки', !pill('LOADING-city', 1).includes('data-city-region') && !pill('LOADING-city', 1).includes('data-city-manual'));
  check('страница: введённый вручную — «не из справочника»', pill('UNLOADING-city', 1).includes('data-city-manual') && pill('UNLOADING-city', 1).includes('не из справочника'), pill('UNLOADING-city', 1).slice(0, 600));
  check('страница: подсказок-datalist городов больше нет', !html.includes('order-stop-cities'));

  // Направления: группа — город справочника; два Кировска — разные направления.
  const N = { carrierName: 'ООО «Города-18»', carrierRate: 50000, carrierVat: 'NONE' };
  const d1 = (await mk({ ...N, loadingStops: [{ city: 'Кировск', cityId: KLEN }], unloadingStops: [{ city: 'москва' }] }))?.order;
  const d2 = (await mk({ ...N, loadingStops: [{ city: 'Кировск', cityId: KMUR }], unloadingStops: [{ city: 'г. Москва' }] }))?.order;
  const d3 = (await mk({ ...N, loadingStops: [{ city: 'Кировск', cityId: KMUR }], unloadingStops: [{ city: 'МОСКВА' }] }))?.order;
  check('заявки для направлений созданы', !!(d1 && d2 && d3));
  p = await page('/carriers?view=directions', B.cookie);
  const rowOf = (h, attr, id) => { const i = h.indexOf(`${attr}="${id}"`); return i < 0 ? '' : h.slice(i, h.indexOf('</tr>', i)); };
  const tripsIn = (row) => (row.match(/data-d-trips(?:="[^"]*")?[^>]*>(\d+)</) || [])[1];
  const rLen = rowOf(p.html, 'data-direction', `id:${KLEN}→id:${MSK}`);
  const rMur = rowOf(p.html, 'data-direction', `id:${KMUR}→id:${MSK}`);
  check('направления: два Кировска — два направления (1 и 2 рейса)', tripsIn(rLen) === '1' && tripsIn(rMur) === '2', `${rLen.slice(0, 200)} | ${rMur.slice(0, 200)}`);
  check('регион — подсказка при наведении на город', rMur.includes('title="Мурманская обл"') && rLen.includes('title="Ленинградская обл"'));
  check('«москва», «г. Москва», «МОСКВА» — один город «Москва»', rMur.includes('>Москва<') && !rMur.includes('МОСКВА'));

  // Копия заявки — с городами справочника.
  r = await action('copyOrder', [o1.id], { cookie: A.cookie, path: `/orders/${o1.number}` });
  check('копия заявки сохраняет города справочника', r.data?.ok === true && r.data.order.loadingStops[0].cityId === MSK && r.data.order.loadingStops[1].cityId === KMUR
    && r.data.order.unloadingStops[0].cityId === null, JSON.stringify(r.data?.order?.loadingStops));

  // Подготовка БД при выкатке (prepare-db): DDL совпадает с db push — проверка в коде.
  const prep = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../prisma/prepare-db.ts'), 'utf8');
  check('prepare-db: шаг 9 создаёт City, cityId, индексы и внешний ключ', ['CREATE TABLE "City"', '"City_fiasId_key"', '"City_nameKey_idx"', '"OrderStop_cityId_idx"', '"OrderStop_cityId_fkey"', 'ON DELETE SET NULL', 'seedCities', 'linkStopsToCities'].every((x) => prep.includes(x)));
}

console.log('\n▶ 0.18.1: экран «Города»');
{
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  const aId = await userId('calls-a@detroid.ru');
  const bId = await userId('calls-b@detroid.ru');
  const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
  const leadB = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [bId])).rows[0];
  const city = async (name, region) => (await db.query(`select id from "City" where name=$1 and region is not distinct from $2`, [name, region])).rows[0]?.id;
  const SPB = await city('Санкт-Петербург', null);
  const KALUGA = await city('Калуга', 'Калужская обл');
  const MSK = await city('Москва', null);
  const mk = async (cookie, leadId, loading, unloading) => (await action('createOrder', [leadId, { status: 'NEW', loadingStops: loading.map((c) => ({ city: c })), unloadingStops: unloading.map((c) => ({ city: c })) }], { cookie, path: '/orders' })).data?.order;
  const o1 = await mk(A.cookie, leadA.id, ['Питер'], ['Тверь']);
  const o2 = await mk(A.cookie, leadA.id, ['г. питер'], ['Шушары']);
  const o3 = await mk(B.cookie, leadB.id, ['Питер'], ['Ворсино']);
  check('заявки с написаниями не из справочника созданы', !!(o1 && o2 && o3) && o1.loadingStops[0].cityId === null);
  const C = (name, ...args) => action(name, args, { cookie: B.cookie, path: '/cities' });
  const stopOf = async (orderId, kind = 'LOADING') => (await db.query(`select s.id, s.city, s."cityId" from "OrderStop" s where s."orderId"=$1 and kind=$2 order by position limit 1`, [orderId, kind])).rows[0];

  // Экран. По умолчанию (0.19.3) — «В заявках»; «Не из справочника» — ?view=manual.
  const p0 = await page('/cities', B.cookie);
  const html0 = p0.html.replace(/<script[\s\S]*?<\/script>/g, '');
  const tabOrder = [...html0.matchAll(/data-cities-tab="(\w+)"/g)].map((m) => m[1]).join(',');
  check('0.19.3: вкладки по порядку «В заявках» → «Не из справочника» → «Весь справочник»', tabOrder === 'used,manual,all', tabOrder);
  check('0.19.3: /cities открывает «В заявках»', p0.status === 200 && html0.includes('data-cities="used"')
    && /data-cities-tab="used"[^>]*aria-current="page"|aria-current="page"[^>]*data-cities-tab="used"/.test(html0)
    && /data-cities-tab="used"[^>]*href="\/cities"/.test(html0) && /data-cities-tab="manual"[^>]*href="\/cities\?view=manual"/.test(html0), html0.slice(html0.indexOf('data-cities-tabs'), html0.indexOf('data-cities-tabs') + 900));
  check('0.19.3: старый адрес ?view=used — тоже «В заявках»', (await page('/cities?view=used', B.cookie)).html.includes('data-cities="used"'));
  let p = await page('/cities?view=manual', B.cookie);
  const html = p.html.replace(/<script[\s\S]*?<\/script>/g, '');
  const sp = (key) => { const i = html.indexOf(`data-spelling="${key}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</tr>', i)); };
  check('/cities?view=manual у менеджера: вкладка «Не из справочника»', p.status === 200 && html.includes('data-cities="manual"')
    && /data-cities-tab="manual"[^>]*aria-current="page"|aria-current="page"[^>]*data-cities-tab="manual"/.test(html), p.status);
  check('«Питер» и «г. питер» — одна строка, 3 заявки (и чужие), «также: питер»', /data-s-count[^>]*>3</.test(sp('питер')) && sp('питер').includes('>Питер<') && sp('питер').includes('также: <!-- -->питер'), sp('питер').slice(0, 500));
  check('кнопки «Объединить» и «В справочник»', sp('питер').includes('data-s-merge') && sp('питер').includes('data-s-add'));
  check('в меню — «Города»', html.includes('href="/cities"') && />Города</.test(html));
  check('поиск в шапке на «Городах»', html.includes('Поиск: город, регион, написание…'));
  check('/cities без входа — на вход', [302, 303, 307].includes((await page('/cities')).status));
  check('«Весь справочник» — 1117 городов, «В заявках» — с Москвой', (await page('/cities?view=all', A.cookie)).html.split('data-city-row=').length - 1 >= 1117
    && (await page('/cities?view=used', A.cookie)).html.includes(`data-city-row="${MSK}"`));

  // Объединение написания (любой менеджер, в том числе чужие заявки).
  let r = await C('mergeCitySpelling', 'питер', SPB);
  check('«Питер» → Санкт-Петербург: изменено в 3 заявках', r.data?.ok === true && r.data.count === 3, JSON.stringify(r.data));
  const s1 = await stopOf(o1.id), s2 = await stopOf(o2.id), s3 = await stopOf(o3.id);
  check('текст заменён и точки связаны (в т. ч. «г. питер» и чужие заявки)', [s1, s2, s3].every((s) => s.city === 'Санкт-Петербург' && s.cityId === SPB), JSON.stringify([s1, s2, s3]));
  const alias = (await db.query(`select id, name, "cityId" from "CityAlias" where "nameKey"='питер'`)).rows[0];
  check('написание запомнено: «Питер» → Санкт-Петербург', alias?.cityId === SPB && alias.name === 'Питер', JSON.stringify(alias));
  r = await C('mergeCitySpelling', 'питер', SPB);
  check('повторное объединение — «уже нет»', r.data?.ok === false && r.data.error.includes('уже нет'), JSON.stringify(r.data));
  const o4 = await mk(A.cookie, leadA.id, ['ПИТЕР'], ['Тверь']);
  check('новая заявка с «ПИТЕР» связывается сама', o4?.loadingStops[0].city === 'Санкт-Петербург' && o4.loadingStops[0].cityId === SPB, JSON.stringify(o4?.loadingStops));
  r = await C('listCityOptions');
  check('в подсказках у Санкт-Петербурга — «Питер»', JSON.stringify(r.data?.cities?.find((c) => c.id === SPB)?.aliases) === '["Питер"]');
  p = await page('/cities?view=used', B.cookie);
  check('«В заявках»: у Санкт-Петербурга написание «Питер» с «×»', p.html.includes(`data-alias="${alias.id}"`) && p.html.includes('Забыть написание «Питер»'));
  check('«Не из справочника»: «питер» больше нет', !(await page('/cities?view=manual', B.cookie)).html.includes('data-spelling="питер"'));

  // Своё место из написания.
  r = await C('createCity', { name: 'г. Шушары', region: 'Ленинградская обл' }, 'шушары');
  const SHU = r.data?.id;
  check('«В справочник»: место «Шушары» добавлено и связано с 1 заявкой', r.data?.ok === true && r.data.count === 1, JSON.stringify(r.data));
  const shu = (await db.query(`select name, region, source::text from "City" where id=$1`, [SHU])).rows[0];
  const s2u = await stopOf(o2.id, 'UNLOADING');
  check('место: без «г.», регион, «своё»; точка связана', shu?.name === 'Шушары' && shu.region === 'Ленинградская обл' && shu.source === 'MANUAL' && s2u.cityId === SHU && s2u.city === 'Шушары', JSON.stringify([shu, s2u]));
  r = await C('createCity', { name: 'шушары', region: 'ленинградская обл' });
  check('дубль (то же название и регион) — ошибка', r.data?.ok === false && r.data.error.includes('уже есть в справочнике'), JSON.stringify(r.data));
  r = await C('createCity', { name: 'Питер', region: '' });
  check('название, которое — другое написание города, — ошибка', r.data?.ok === false && r.data.error.includes('другое написание города «Санкт-Петербург»'), JSON.stringify(r.data));
  r = await C('createCity', { name: '  ', region: '' });
  check('пустое название — ошибка', r.data?.ok === false && r.data.error === 'Укажите название');
  r = await C('createCity', { name: 'Шушары', region: 'Московская обл' });
  const SHU2 = r.data?.id;
  check('то же название в другом регионе — можно', r.data?.ok === true && r.data.count === 0);
  r = await C('deleteCity', SHU2);
  check('неиспользуемое своё место удаляется', r.data?.ok === true && !(await db.query(`select 1 from "City" where id=$1`, [SHU2])).rows.length);

  // «Добавить место» с нуля: заявки с однозначным названием связываются сами.
  r = await C('createCity', { name: 'Ворсино', region: 'Калужская обл' });
  const VOR = r.data?.id;
  check('«Добавить место»: «Ворсино» — связано с 1 заявкой', r.data?.ok === true && r.data.count === 1 && (await stopOf(o3.id, 'UNLOADING')).cityId === VOR, JSON.stringify(r.data));
  r = await C('updateCity', VOR, { name: 'Ворсино (индустриальный парк)', region: 'Калужская обл' });
  check('переименование своего места меняет текст в заявках', r.data?.ok === true && r.data.count === 1 && (await stopOf(o3.id, 'UNLOADING')).city === 'Ворсино (индустриальный парк)', JSON.stringify(r.data));
  r = await C('deleteCity', VOR);
  check('место из заявок не удаляется', r.data?.ok === false && r.data.error.includes('есть в заявках (1)'), JSON.stringify(r.data));
  r = await C('updateCity', MSK, { name: 'Мск', region: '' });
  const r2 = await C('deleteCity', MSK);
  const r3 = await C('mergeCity', MSK, KALUGA);
  check('города начального списка не меняются, не удаляются и не объединяются', r.data?.ok === false && r2.data?.ok === false && r3.data?.ok === false
    && r.data.error.includes('менять нельзя') && (await db.query(`select name from "City" where id=$1`, [MSK])).rows[0].name === 'Москва', JSON.stringify([r.data, r2.data, r3.data]));

  // Объединение своего места с городом справочника.
  r = await C('mergeCity', VOR, VOR);
  check('объединение с самим собой — ошибка', r.data?.ok === false);
  r = await C('mergeCity', VOR, KALUGA);
  const s3u = await stopOf(o3.id, 'UNLOADING');
  check('место объединено с Калугой: заявки перешли, место удалено', r.data?.ok === true && r.data.count === 1 && s3u.cityId === KALUGA && s3u.city === 'Калуга'
    && !(await db.query(`select 1 from "City" where id=$1`, [VOR])).rows.length, JSON.stringify([r.data, s3u]));
  const vAlias = (await db.query(`select id, "cityId" from "CityAlias" where "nameKey"='ворсино (индустриальный парк)'`)).rows[0];
  check('название места запомнено как написание Калуги', vAlias?.cityId === KALUGA);
  r = await C('deleteCityAlias', vAlias.id);
  check('«×» у написания — забыто, заявки не меняются', r.data?.ok === true && !(await db.query(`select 1 from "CityAlias" where id=$1`, [vAlias.id])).rows.length && (await stopOf(o3.id, 'UNLOADING')).city === 'Калуга');

  // Без входа — ничего.
  const before = (await db.query(`select count(*)::int n from "City"`)).rows[0].n;
  r = await action('createCity', [{ name: 'Хакерово', region: '' }], { path: '/cities' });
  const r4 = await action('mergeCitySpelling', ['тверь', MSK], { path: '/cities' });
  check('без входа — не добавить и не объединить', r.data?.ok !== true && r4.data?.ok !== true && (await db.query(`select count(*)::int n from "City"`)).rows[0].n === before
    && (await stopOf(o1.id, 'UNLOADING')).city === 'Тверь');
}

console.log('\n▶ 0.18.2–0.18.3: подсказки DaData — города и компании (имитация)');
{
  const PORT = Number(process.env.E2E_DADATA_PORT ?? 0);
  const KEY = process.env.E2E_DADATA_KEY ?? '';
  if (!PORT || !KEY) {
    check('имитация DaData настроена (E2E_DADATA_PORT, E2E_DADATA_KEY; сайт запущен с DADATA_SUGGEST_URL)', false);
  } else {
    // Имитация suggest/address: «янин…» — посёлок Янино-1, «бугр…» — деревня Бугры, «сбой…» — ошибка 500.
    const hits = [];
    const run = Math.random().toString(36).slice(2, 8);
    const FY = `smoke-fias-yan-${run}`, FB = `smoke-fias-bug-${run}`;
    const sugg = (name, type, fias, area, lat, lon) => ({ value: name, data: { region_with_type: 'Ленинградская обл', region_type: 'обл', area_with_type: area, city: null, settlement: name, settlement_type_full: type, settlement_fias_id: fias, fias_id: fias, geo_lat: lat, geo_lon: lon } });
    const mock = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        let q = {};
        try { q = JSON.parse(body); } catch { /* пусто */ }
        hits.push({ path: req.url, auth: req.headers.authorization, body: q });
        const text = String(q.query ?? '').toLowerCase();
        if (text.startsWith('сбой')) { res.writeHead(500); return res.end('{}'); }
        if (req.url === '/suggest/party') {
          const party = (inn, name, status, extra = {}) => ({ value: name, data: { inn, type: inn.length === 12 ? 'INDIVIDUAL' : 'LEGAL', branch_type: 'MAIN', name: { short_with_opf: name }, state: { status }, ...extra } });
          const parties = /^\d+$/.test(text)
            ? [party(text, 'ООО "СМОУК ТРАНС"', 'ACTIVE', { management: { name: 'Петров Пётр Петрович', post: 'ГЕНЕРАЛЬНЫЙ ДИРЕКТОР' }, address: { value: 'г Казань, ул Баумана, д 1', data: { city: 'Казань' } } })]
            : text.startsWith('ромаш') ? [party('7701000001', 'ООО "РОМАШКА"', 'ACTIVE'), party('500100732259', 'ИП Ромашкин Иван Иванович', 'LIQUIDATED')] : [];
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ suggestions: parties }));
        }
        const suggestions = text.startsWith('янин') ? [sugg('Янино-1', 'поселок', FY, 'Всеволожский р-н', '59.9466', '30.5627')]
          : text.startsWith('бугр') ? [sugg('Бугры', 'деревня', FB, 'Всеволожский р-н', '60.0662', '30.3911')] : [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ suggestions }));
      });
    });
    await new Promise((ok) => mock.listen(PORT, '127.0.0.1', ok));
    try {
      const A = await login('calls-a@detroid.ru', 'CallsPass123');
      const B = await login('calls-b@detroid.ru', 'CallsPass123');
      const aId = await userId('calls-a@detroid.ru');
      const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
      const rnd = Array.from({ length: 5 }, () => 'абвгдежзиклмнопрстуф'[Math.floor(Math.random() * 20)]).join('');
      const suggest = async (q, cookie = A.cookie) => {
        const res = await fetch(`${BASE}/api/cities/suggest?q=${encodeURIComponent(q)}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
        const text = await res.text();
        let json; try { json = JSON.parse(text); } catch { /* не JSON */ }
        return { status: res.status, json, text };
      };

      let n = hits.length;
      let r = await suggest(`Янино ${rnd}`, null);
      check('без входа — на вход, DaData не спрашиваем', [302, 303, 307].includes(r.status) && hits.length === n, r.status);
      n = hits.length;
      const q = `Янино ${rnd}`;
      r = await suggest(q);
      const it = r.json?.items?.[0];
      check('подсказка DaData: Янино-1, поселок, регион с районом; без координат и лишнего', r.json?.ok === true && r.json.enabled === true && r.json.items.length === 1
        && JSON.stringify(it) === JSON.stringify({ fiasId: FY, name: 'Янино-1', region: 'Ленинградская обл, Всеволожский р-н', kind: 'поселок' }), r.text.slice(0, 300));
      const h = hits[n];
      check('сервер спросил DaData со своим ключом: Token, границы город…посёлок, текст ввода', hits.length === n + 1 && h.path === '/suggest/address' && h.auth === `Token ${KEY}`
        && h.body.query === q && h.body.from_bound?.value === 'city' && h.body.to_bound?.value === 'settlement', JSON.stringify(h));
      await suggest(`г. ЯНИНО ${rnd.toUpperCase()}`);
      await suggest(q);
      check('тот же ввод (регистр, «г.») — из кэша, лимит не тратится', hits.length === n + 1, hits.length - n);
      r = await suggest('ян');
      check('короче 3 букв — DaData не спрашиваем', r.json?.ok === true && r.json.items.length === 0 && hits.length === n + 1);
      r = await suggest(`Сбой ${rnd}`);
      check('DaData ответила ошибкой — пустой список, сайт работает', r.status === 200 && r.json?.ok === true && r.json.items.length === 0 && hits.length === n + 2);

      // Ключ не уходит в браузер: ни в ответах, ни в страницах, ни в скриптах.
      const pages = [await page('/cities', A.cookie), await page('/orders', A.cookie), await page('/leads', A.cookie), await page('/carriers', A.cookie)];
      const scripts = [...new Set(pages.flatMap((p) => [...p.html.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1])))];
      const bodies = await Promise.all(scripts.map(async (src) => (await fetch(BASE + src)).text()));
      check(`ключ DaData не попадает в браузер (страницы и ${scripts.length} скриптов)`, scripts.length > 3 && ![r.text, ...pages.map((p) => p.html), ...bodies].some((t) => t.includes(KEY)));
      check('скрипты знают /api/cities/suggest, /api/companies/suggest и «Подсказки: DaData»', bodies.some((t) => t.includes('/api/cities/suggest'))
        && bodies.some((t) => t.includes('/api/companies/suggest')) && bodies.some((t) => t.includes('Подсказки: DaData')));

      // Выбор подсказки в заявке: город сохраняется в справочник.
      const C = (name, ...args) => action(name, args, { cookie: B.cookie, path: '/cities' });
      r = await C('addDadataCity', 'smoke-fias-unknown');
      check('неизвестная подсказка — «устарела», без города', r.data?.ok === false && r.data.error.includes('устарела') && !(await db.query(`select 1 from "City" where "fiasId"='smoke-fias-unknown'`)).rows.length, JSON.stringify(r.data));
      r = await C('addDadataCity', FY);
      const YAN = r.data?.city?.id;
      const yan = (await db.query(`select name, region, source::text, lat, lon from "City" where id=$1`, [YAN])).rows[0];
      check('выбор подсказки: Янино-1 в справочнике (DaData, регион, координаты)', r.data?.ok === true && r.data.city.name === 'Янино-1' && JSON.stringify(r.data.city.aliases) === '[]'
        && yan?.source === 'DADATA' && yan.region === 'Ленинградская обл, Всеволожский р-н' && Math.abs(yan.lat - 59.9466) < 1e-6 && Math.abs(yan.lon - 30.5627) < 1e-6, JSON.stringify([r.data, yan]));
      r = await action('addDadataCity', [FY], { cookie: A.cookie, path: '/orders' });
      check('повторный выбор (другой менеджер) — тот же город, без дубля', r.data?.ok === true && r.data.city.id === YAN
        && (await db.query(`select count(*)::int n from "City" where "fiasId"=$1`, [FY])).rows[0].n === 1);
      const order = (await action('createOrder', [leadA.id, { status: 'NEW', loadingStops: [{ city: 'Янино-1', cityId: YAN }], unloadingStops: [{ city: 'Тверь' }] }], { cookie: A.cookie, path: '/orders' })).data?.order;
      check('заявка с городом из DaData связана со справочником', order?.loadingStops[0].cityId === YAN && order.loadingStops[0].city === 'Янино-1', JSON.stringify(order?.loadingStops));
      r = await C('listCityOptions');
      check('город из DaData — в подсказках справочника у всех', !!r.data?.cities?.some((c) => c.id === YAN));
      const u = await C('updateCity', YAN, { name: 'Янино', region: '' });
      const d = await C('deleteCity', YAN);
      const m = await C('mergeCity', YAN, (await db.query(`select id from "City" where name='Тверь'`)).rows[0].id);
      check('город из DaData не меняется, не удаляется и не объединяется', u.data?.ok === false && d.data?.ok === false && m.data?.ok === false && u.data.error.includes('DaData')
        && (await db.query(`select name from "City" where id=$1`, [YAN])).rows[0]?.name === 'Янино-1', JSON.stringify([u.data, d.data, m.data]));
      const all = (await page('/cities?view=all', B.cookie)).html;
      const row = all.slice(all.indexOf(`data-city-row="${YAN}"`), all.indexOf('</tr>', all.indexOf(`data-city-row="${YAN}"`)));
      check('«Весь справочник»: отметка «DaData», не «своё место»', row.includes('data-c-dadata') && !row.includes('data-c-own'), row.slice(0, 300));

      // «В справочник» из подсказки DaData: написание связывается, данные — из DaData.
      const o2 = (await action('createOrder', [leadA.id, { status: 'NEW', loadingStops: [{ city: 'Бугры' }], unloadingStops: [{ city: 'Тверь' }] }], { cookie: A.cookie, path: '/orders' })).data?.order;
      check('заявка с «Бугры» — не из справочника', o2?.loadingStops[0].cityId === null);
      r = await C('createCity', { name: 'Бугры', region: '' }, 'бугры', FB);
      check('«В справочник» без показанной подсказки — «устарела»', r.data?.ok === false && r.data.error.includes('устарела'), JSON.stringify(r.data));
      await suggest(`Бугры ${rnd}`, B.cookie);
      r = await C('createCity', { name: 'Что угодно', region: 'Не тот' }, 'бугры', FB);
      const bug = (await db.query(`select id, name, region, source::text, lat from "City" where "fiasId"=$1`, [FB])).rows[0];
      const s2 = (await db.query(`select city, "cityId" from "OrderStop" where "orderId"=$1 and kind='LOADING'`, [o2?.id])).rows[0];
      check('«В справочник» из DaData: название и регион из подсказки, заявка связана', r.data?.ok === true && r.data.count === 1 && bug?.name === 'Бугры'
        && bug.region === 'Ленинградская обл, Всеволожский р-н' && bug.source === 'DADATA' && bug.lat > 60 && s2?.cityId === bug.id, JSON.stringify([r.data, bug, s2]));
      r = await C('createCity', { name: 'Бугры', region: '' }, null, FB);
      check('тот же город из DaData второй раз — «уже есть в справочнике»', r.data?.ok === false && r.data.error.includes('уже есть в справочнике'), JSON.stringify(r.data));

      const before = (await db.query(`select count(*)::int n from "City"`)).rows[0].n;
      r = await action('addDadataCity', [FY], { path: '/orders' });
      check('без входа — город из DaData не добавить', r.data?.ok !== true && (await db.query(`select count(*)::int n from "City"`)).rows[0].n === before);

      // 0.18.3: компании по ИНН или названию.
      const company = async (q, cookie = A.cookie) => {
        const res = await fetch(`${BASE}/api/companies/suggest?q=${encodeURIComponent(q)}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
        const text = await res.text();
        let json; try { json = JSON.parse(text); } catch { /* не JSON */ }
        return { status: res.status, json, text };
      };
      const INN = '77' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
      n = hits.length;
      r = await company(INN, null);
      check('компании без входа — на вход, DaData не спрашиваем', [302, 303, 307].includes(r.status) && hits.length === n, r.status);
      r = await company(INN.slice(0, 9));
      check('неполный ИНН (9 цифр) — DaData не спрашиваем', r.json?.ok === true && r.json.items.length === 0 && hits.length === n);
      r = await company(INN);
      const co = r.json?.items?.[0];
      check('ИНН → компания: «ООО "СМОУК ТРАНС"», город, руководитель с должностью, действующая', r.json?.ok === true && r.json.enabled === true && r.json.items.length === 1
        && JSON.stringify(co) === JSON.stringify({ inn: INN, name: 'ООО "СМОУК ТРАНС"', city: 'Казань', director: 'Петров Пётр Петрович, генеральный директор', status: 'ACTIVE' }), r.text.slice(0, 300));
      const hp = hits[n];
      check('запрос компаний: /party с ключом, только головные, ИНН без пробелов', hits.length === n + 1 && hp.path === '/suggest/party' && hp.auth === `Token ${KEY}`
        && hp.body.query === INN && JSON.stringify(hp.body.branch_type) === '["MAIN"]', JSON.stringify(hp));
      await company(`${INN.slice(0, 4)} ${INN.slice(4)}`);
      check('тот же ИНН с пробелом — из кэша', hits.length === n + 1);
      r = await company(`Ромашка ${rnd}`);
      check('название → компании; у ликвидированной — состояние, у ИП без руководителя', r.json?.items?.length === 2 && r.json.items[1].status === 'LIQUIDATED'
        && r.json.items[1].director === null && r.json.items[0].name === 'ООО "РОМАШКА"' && hits.length === n + 2 && hits[n + 1].body.query === `Ромашка ${rnd}`, r.text.slice(0, 300));
      check('ответ компаний без ключа', !r.text.includes(KEY));

      // Выбор подсказки: лид — название и ИНН одним сохранением; заявка — перевозчик в справочник.
      const lead2 = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
      r = await action('updateLead', [{ id: lead2.id, company: co.name, inn: co.inn }], { cookie: A.cookie, path: '/leads/' + lead2.id });
      check('лид: название и ИНН из подсказки сохранены вместе', r.data?.ok === true && r.data.lead.company === 'ООО "СМОУК ТРАНС"' && r.data.lead.inn === INN, JSON.stringify(r.data).slice(0, 300));
      r = await action('updateOrder', [order.id, { carrierName: co.name, carrierInn: co.inn }], { cookie: A.cookie, path: '/orders' });
      const carrier = (await db.query(`select name from "Carrier" where inn=$1`, [INN])).rows[0];
      check('заявка: перевозчик из подсказки сохранён и добавлен в справочник', r.data?.ok === true && r.data.order.carrierName === 'ООО "СМОУК ТРАНС"' && r.data.order.carrierInn === INN
        && carrier?.name === 'ООО "СМОУК ТРАНС"', JSON.stringify([r.data?.ok, carrier]));
    } finally {
      await new Promise((ok) => mock.close(ok));
    }
  }
}

console.log('\n▶ Отказ / Проигрыш (0.19.1)');
{
  // manager1 к этому месту удалён — берём менеджеров «Звонков».
  const M1 = await login('calls-a@detroid.ru', 'CallsPass123');
  const M2 = await login('calls-b@detroid.ru', 'CallsPass123');
  const users = Object.fromEntries((await db.query(`select email, id, name from "User" where email in ('calls-a@detroid.ru','calls-b@detroid.ru')`)).rows.map((u) => [u.email, u]));
  const u1 = users['calls-a@detroid.ru'], u2 = users['calls-b@detroid.ru'];
  check('менеджеры для проверки отказа входят', !!M1.cookie && !!M2.cookie && !!u1 && !!u2);
  const rnd = Math.random().toString(36).slice(2, 8);
  const company = `ООО «Отказник ${rnd}»`;
  const phone = `+7 901 ${String(Math.floor(Math.random() * 900) + 100)}-${String(Math.floor(Math.random() * 90) + 10)}-${String(Math.floor(Math.random() * 90) + 10)}`;
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });

  let r = await action('listRefusalReasons', [], { cookie: M1.cookie });
  const reasons = r.data?.reasons ?? [];
  check('причины по умолчанию: 7, по порядку, «Другое» — с комментарием', r.data?.ok === true && reasons.map((x) => x.name).join('|') === 'Дорого|Нет перевозок|Работают с другим поставщиком|Не выходит на связь|Неверные контакты|Не наш клиент|Другое'
    && reasons.filter((x) => x.requireComment).map((x) => x.name).join() === 'Другое', JSON.stringify(r.data));
  const R = Object.fromEntries(reasons.map((x) => [x.name, x.id]));

  r = await action('createLead', [{ company, phone }], { cookie: M1.cookie });
  const lid = r.data?.lead?.id;
  check('лид для отказа создан (менеджер А)', r.data?.ok === true && !!lid, JSON.stringify(r.data).slice(0, 200));
  const P = { cookie: M1.cookie, path: '/leads/' + lid };
  const tagName = `Отказной ${rnd}`;
  r = await action('createLeadTag', [{ leadId: lid, name: tagName, color: 'teal' }], P);
  await action('updateLead', [{ id: lid, nextCallDate: today }], P);
  const input = {
    status: 'NEW', loadingStops: [{ city: 'Москва', street: 'Складская 1', contact: null }], unloadingStops: [{ city: 'Тула', street: 'Заводская 2', contact: null }],
    loadingDate: '2026-12-10', unloadingDate: '2026-12-11', cargo: 'Палеты', weightTons: 10, volumeM3: null, vehicleType: 'Тент', clientRate: 50000, carrierRate: 40000,
    carrierName: 'ИП Отказов', driverName: null, driverPhone: null, vehiclePlate: null, comment: null,
  };
  r = await action('createOrder', [lid, input], { cookie: M1.cookie, path: '/orders' });
  const num = r.data?.order?.number;
  check('у лида есть заявка и дата звонка', r.data?.ok === true && !!num && (await page('/calls', M1.cookie)).html.includes(company), JSON.stringify(r.data).slice(0, 200));

  r = await action('refuseLead', [lid, R['Дорого'], ''], { cookie: M2.cookie, path: '/leads/' + lid });
  check('чужой менеджер в отказ отправить не может', r.data?.ok === false && r.data.error === 'Нет доступа к этому лиду', JSON.stringify(r.data));
  r = await action('refuseLead', [lid, R['Другое'], '   '], P);
  check('«Другое» без комментария — нельзя', r.data?.ok === false && String(r.data.error).includes('напишите комментарий'), JSON.stringify(r.data));
  r = await action('refuseLead', [lid, 'нет-такой', ''], P);
  check('неизвестная причина — нельзя', r.data?.ok === false && r.data.error === 'Выберите причину отказа', JSON.stringify(r.data));
  r = await action('refuseLead', [lid, R['Дорого'], 'x'.repeat(1001)], P);
  check('комментарий длиннее 1000 — нельзя', r.data?.ok === false && String(r.data.error).includes('1000'), JSON.stringify(r.data));
  r = await action('refuseLead', [lid, R['Дорого'], ''], { path: '/leads/' + lid });
  check('без входа — ничего', !r.data?.ok, JSON.stringify(r.data ?? null).slice(0, 100));
  check('…лид всё ещё у менеджера А', (await db.query(`select "assignedManagerId" m from "Lead" where id=$1`, [lid])).rows[0]?.m === u1.id);

  r = await action('refuseLead', [lid, R['Дорого'], '  Перезвонить весной  '], P);
  const row = async () => (await db.query(`select "assignedManagerId" m, "stageId" s, "nextCallDate" d, "refusalReason" rr, "refusalComment" rc, "refusedByName" rb, "refusedAt" ra, position from "Lead" where id=$1`, [lid])).rows[0];
  let L = await row();
  check('в отказ: без менеджера, этапа и даты звонка; причина, комментарий, кто, когда', r.data?.ok === true && L.m === null && L.s === null && L.d === null && L.rr === 'Дорого'
    && L.rc === 'Перезвонить весной' && L.rb === u1.name && L.ra && Date.now() - new Date(L.ra).getTime() < 60000, JSON.stringify([r.data, L]));
  const ev = async () => (await db.query(`select text, "authorId" from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [lid])).rows[0];
  let e = await ev();
  check('в чаттере: «Отказ: Дорого — «Перезвонить весной»» от менеджера А', e?.text === 'Отказ: Дорого — «Перезвонить весной»' && e.authorId === u1.id, JSON.stringify(e));
  r = await action('refuseLead', [lid, R['Дорого'], ''], { cookie: ADMIN, path: '/leads/' + lid });
  check('повторно в отказ — нельзя', r.data?.ok === false && r.data.error === 'Лид уже в отказе', JSON.stringify(r.data));

  check('нет на доске менеджера и у Admin', !(await page('/leads', M1.cookie)).html.includes(company) && !(await page('/leads', ADMIN)).html.includes(company));
  check('нет в «Звонках»', !(await page('/calls', M1.cookie)).html.includes(company) && !(await page('/calls', ADMIN)).html.includes(company));
  let pc = await page('/clients', M2.cookie);
  const tile = pc.html.slice(pc.html.lastIndexOf('data-client-tile=', pc.html.indexOf(company)), pc.html.indexOf(company) + 3000);
  check('«Клиенты»: плитка с лентой «Проигрыш», менеджер «—»', pc.status === 200 && tile.includes(`data-client-tile="${lid}"`) && tile.includes('data-client-refused') && tile.includes('data-lost-ribbon') && tile.includes('Отказ: Дорого') && tile.includes('>—</span>'), tile.slice(0, 300));
  const nRef = (await db.query(`select count(*)::int n from "Lead" where "refusedAt" is not null`)).rows[0].n;
  check('кнопка «Отказы (N)»', new RegExp(`data-clients-scope="refused"[^>]*>Отказы<span[^>]*>${nRef}<`).test(pc.html), (pc.html.match(/data-clients-scope="refused"[^]*?<\/button>/) || [''])[0]);
  check('…дата последней заявки видна (как у всех)', tile.includes('Заявка '), tile.slice(0, 100));

  let pl = await page('/leads/' + lid, M2.cookie);
  check('карточку в отказе открывает любой менеджер', pl.status === 200 && pl.html.includes('data-refused-lead') && pl.html.includes(company) && pl.html.includes(phone), pl.status);
  check('…лента «Проигрыш», причина, комментарий, кто', pl.html.includes('data-lost-ribbon') && /data-refusal-info[^]*Отказ: Дорого[^]*Перезвонить весной/.test(pl.html) && pl.html.slice(pl.html.indexOf('data-refusal-info'), pl.html.indexOf('data-refusal-info') + 600).includes(u1.name));
  check('…только чтение: без поля записи, этапов, «В отказ»; есть «Взять себе»', !pl.html.includes('data-chatter-send') && !pl.html.includes('lead-stagebar') && !pl.html.includes('data-refuse-lead') && pl.html.includes('data-take-self') && !pl.html.includes('data-assign-lead'));
  check('…история видна', pl.html.includes('Отказ: Дорого'));
  check('…заявки менеджеру не видны', !pl.html.includes('Заявки клиента') && !pl.html.includes('ИП Отказов'));
  pl = await page('/leads/' + lid, ADMIN);
  check('Admin: заявки клиента видны, «Назначить» с выбором менеджера', pl.html.includes('Заявки клиента') && pl.html.includes('data-assign-lead') && pl.html.includes(`<option value="${u2.id}"`) && !pl.html.includes('data-take-self'));

  r = await action('updateLead', [{ id: lid, contactName: 'Правка' }], { cookie: M2.cookie, path: '/leads/' + lid });
  const roErr = 'Лид в отказе — сначала нажмите «Взять себе»';
  check('правка полей — нельзя (и бывшему владельцу)', r.data?.ok === false && r.data.error === roErr, JSON.stringify(r.data));
  r = await action('updateLead', [{ id: lid, contactName: 'Правка' }], { cookie: ADMIN, path: '/leads/' + lid });
  check('…и Admin', r.data?.ok === false && r.data.error === roErr, JSON.stringify(r.data));
  r = await action('addComment', [lid, 'запись', []], { cookie: M2.cookie, path: '/leads/' + lid });
  check('запись в чаттер лида — нельзя', r.data?.ok === false, JSON.stringify(r.data));
  const evId = (await db.query(`select id from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [lid])).rows[0].id;
  r = await action('deleteFeedItem', [lid, 'event', evId], { cookie: M2.cookie, path: '/leads/' + lid });
  check('удалить запись чаттера — нельзя', r.data?.ok === false && (await db.query(`select 1 from "LeadEvent" where id=$1`, [evId])).rows.length === 1, JSON.stringify(r.data));
  const st = (await db.query(`select id from "Stage" where "ownerId"=$1 order by position limit 1`, [u1.id])).rows[0].id;
  r = await action('setLeadStage', [lid, st], P);
  check('этап — нельзя', r.data?.ok === false && (await row()).s === null, JSON.stringify(r.data));
  const t1 = (await db.query(`select id from "Tag" where "ownerId"=$1 and name=$2`, [u1.id, tagName])).rows[0]?.id;
  r = await action('toggleLeadTag', [lid, t1, false], P);
  check('теги — нельзя', r.data?.ok === false && (await db.query(`select 1 from "LeadTag" where "leadId"=$1`, [lid])).rows.length === 1, JSON.stringify(r.data));
  r = await action('createOrder', [lid, input], { cookie: ADMIN, path: '/orders' });
  check('новая заявка — нельзя (и Admin)', r.data?.ok === false, JSON.stringify(r.data).slice(0, 200));
  r = await action('deleteLead', [lid], { cookie: ADMIN });
  check('удалить — нельзя', r.data?.ok === false && !!(await row()), JSON.stringify(r.data));
  check('логотип — нельзя', (await fetch(`${BASE}/api/leads/${lid}/logo`, { method: 'DELETE', headers: { Cookie: M2.cookie } })).status === 403);

  let po = await page('/orders', M1.cookie);
  check('заявка пропала из «Заявок» бывшего владельца', !po.html.includes(company));
  po = await page(`/orders/${num}`, M1.cookie);
  check('…и страница заявки ему недоступна', !po.html.includes('ИП Отказов'), po.status);
  po = await page(`/orders/${num}`, ADMIN);
  check('Admin: страница заявки — «Менеджер: — (клиент в отказе)»', po.status === 200 && po.html.replace(/<!-- -->/g, '').includes('клиент в отказе'), po.status);
  const oid = (await db.query(`select id from "Order" where number=$1`, [num])).rows[0].id;
  r = await action('addComment', [lid, 'по заявке', [], oid], { cookie: ADMIN, path: `/orders/${num}` });
  check('Admin пишет в чаттер заявки клиента в отказе', r.data?.ok === true, JSON.stringify(r.data).slice(0, 200));
  const pa = await page('/analytics?period=all', ADMIN);
  check('аналитика: строка «Без менеджера»', pa.html.includes('Без менеджера'));

  r = await action('checkLeadOverlap', [{ phone }, null], { cookie: M2.cookie, path: '/leads' });
  const ov = r.data?.overlaps?.[0];
  check('пересечение: «В отказе (Дорого)», открыть может любой', ov?.leadId === lid && ov.refusalReason === 'Дорого' && ov.canOpen === true && ov.managerName === null && ov.stageName === null, JSON.stringify(r.data));

  // Взять себе
  r = await action('takeLead', [lid, null], { cookie: M2.cookie, path: '/leads/' + lid });
  L = await row();
  const first2 = (await db.query(`select id, name from "Stage" where "ownerId"=$1 order by position limit 1`, [u2.id])).rows[0];
  check('«Взять себе»: лид у менеджера Б, первый этап, отказ стёрт', r.data?.ok === true && r.data.managerName === u2.name && L.m === u2.id && L.s === first2.id && L.rr === null && L.rc === null && L.rb === null && L.ra === null, JSON.stringify([r.data, L]));
  const tags2 = (await db.query(`select t.name, t."ownerId" from "LeadTag" lt join "Tag" t on t.id=lt."tagId" where lt."leadId"=$1`, [lid])).rows;
  check('…теги перенесены (как при передаче)', tags2.length === 1 && tags2[0].name === tagName && tags2[0].ownerId === u2.id, JSON.stringify(tags2));
  e = await ev();
  check(`…в чаттере «Взят из отказа (этап «${first2.name}»)»`, e?.text === `Взят из отказа (этап «${first2.name}»)` && e.authorId === u2.id, JSON.stringify(e));
  check('…на доске менеджера Б, редактировать можно', (await page('/leads', M2.cookie)).html.includes(company) && (await action('updateLead', [{ id: lid, contactName: 'Новый контакт' }], { cookie: M2.cookie, path: '/leads/' + lid })).data?.ok === true);
  r = await action('takeLead', [lid, null], { cookie: M1.cookie, path: '/leads/' + lid });
  check('взять уже взятый — нельзя', r.data?.ok === false && String(r.data.error).includes('не в отказе'), JSON.stringify(r.data));
  check('бывшему владельцу карточка снова закрыта', !(await page('/leads/' + lid, M1.cookie)).html.includes(phone));

  // Admin назначает менеджеру
  r = await action('refuseLead', [lid, R['Другое'], 'Ушли к конкурентам'], { cookie: M2.cookie, path: '/leads/' + lid });
  check('владелец (Б) отправил в отказ с «Другое» и комментарием', r.data?.ok === true && (await row()).rr === 'Другое');
  r = await action('takeLead', [lid, null], { cookie: ADMIN, path: '/leads/' + lid });
  check('Admin без выбора менеджера — нельзя', r.data?.ok === false && r.data.error === 'Выберите менеджера', JSON.stringify(r.data));
  const adminId = (await db.query(`select id from "User" where role='ADMIN' order by "createdAt" limit 1`)).rows[0].id;
  r = await action('takeLead', [lid, adminId], { cookie: ADMIN, path: '/leads/' + lid });
  check('…назначить не-менеджеру — нельзя', r.data?.ok === false && String(r.data.error).includes('не является менеджером'), JSON.stringify(r.data));
  r = await action('takeLead', [lid, u1.id], { cookie: ADMIN, path: '/leads/' + lid });
  e = await ev();
  check('Admin назначил менеджеру А: первый этап, запись в чаттере', r.data?.ok === true && (await row()).m === u1.id && e?.text.startsWith(`Из отказа назначен менеджеру ${u1.name} (этап «`), JSON.stringify([r.data, e]));

  // Одновременно «Взять себе» — лид достаётся одному
  await action('refuseLead', [lid, R['Нет перевозок'], ''], P);
  const both = await Promise.all([M1, M2].map((m) => action('takeLead', [lid, null], { cookie: m.cookie, path: '/leads/' + lid })));
  check('два «Взять себе» сразу — лид у одного', both.filter((x) => x.data?.ok === true).length === 1 && both.filter((x) => x.data?.ok === false).length === 1, JSON.stringify(both.map((x) => x.data)));

  // Причины — ведёт Admin
  r = await action('createRefusalReason', [{ name: 'Сезонность', requireComment: false }], { cookie: M1.cookie, path: '/settings' });
  check('менеджер причины не меняет', r.data?.ok === false, JSON.stringify(r.data));
  const name = `Сезонность ${rnd}`;
  r = await action('createRefusalReason', [{ name: `  ${name}  `, requireComment: true }], { cookie: ADMIN, path: '/settings' });
  const added = r.data?.reasons?.at(-1);
  check('Admin добавил причину — в конце списка', r.data?.ok === true && added?.name === name && added.requireComment === true, JSON.stringify(r.data).slice(0, 300));
  r = await action('createRefusalReason', [{ name: name.toUpperCase() }], { cookie: ADMIN, path: '/settings' });
  check('…повтор (без регистра) — нельзя', r.data?.ok === false && String(r.data.error).includes('уже есть'), JSON.stringify(r.data));
  r = await action('updateRefusalReason', [added.id, { name: `${name} (зима)`, requireComment: false }], { cookie: ADMIN, path: '/settings' });
  check('…переименовал и снял «нужен комментарий»', r.data?.ok === true && r.data.reasons.some((x) => x.id === added.id && x.name === `${name} (зима)` && !x.requireComment), JSON.stringify(r.data).slice(0, 300));
  r = await action('updateRefusalReason', [added.id, { name: 'дорого' }], { cookie: ADMIN, path: '/settings' });
  check('…имя другой причины — нельзя', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('deleteRefusalReason', [added.id], { cookie: ADMIN, path: '/settings' });
  check('…удалил', r.data?.ok === true && !r.data.reasons.some((x) => x.id === added.id) && r.data.reasons.length === 7, JSON.stringify(r.data).slice(0, 200));
  // Старые отказы хранят причину текстом — переименование их не меняет.
  const lid2 = (await db.query(`select id from "Lead" where id=$1`, [lid])).rows[0].id;
  const owner2 = (await db.query(`select "assignedManagerId" m from "Lead" where id=$1`, [lid2])).rows[0].m;
  const OC = owner2 === u1.id ? M1.cookie : M2.cookie;
  await action('refuseLead', [lid2, R['Не наш клиент'], ''], { cookie: OC, path: '/leads/' + lid2 });
  r = await action('updateRefusalReason', [R['Не наш клиент'], { name: 'Не наш профиль' }], { cookie: ADMIN, path: '/settings' });
  check('переименование причины не меняет уже отказанных', r.data?.ok === true && (await row()).rr === 'Не наш клиент');
  await action('updateRefusalReason', [R['Не наш клиент'], { name: 'Не наш клиент' }], { cookie: ADMIN, path: '/settings' });
  const ps = await page('/settings', ADMIN);
  check('«Настройки» у Admin — «Причины отказа»', ps.status === 200 && ps.html.includes('data-refusal-reasons') && ps.html.includes('Работают с другим поставщиком'));
  check('…у менеджера — нет', !(await page('/settings', M1.cookie)).html.includes('data-refusal-reasons'));
  const keep = R['Дорого'];
  await db.query(`delete from "RefusalReason" where id<>$1`, [keep]);
  r = await action('deleteRefusalReason', [keep], { cookie: ADMIN, path: '/settings' });
  check('последнюю причину удалить нельзя', r.data?.ok === false && r.data.error === 'Должна остаться хотя бы одна причина', JSON.stringify(r.data));
  await db.query(`delete from "RefusalReason"`);
  r = await action('listRefusalReasons', [], { cookie: M1.cookie });
  check('пустой список заполняется начальным', r.data?.reasons?.length === 7, JSON.stringify(r.data).slice(0, 100));
}

console.log('\n▶ План менеджера по марже (0.19.2)');
{
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const aId = await userId('calls-a@detroid.ru');
  const cur = mskMonth(new Date());
  const shift = (m, n) => { const [y, mm] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mm - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  const next = shift(cur, 1), prev = shift(cur, -1);
  const rub = (n) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n);
  const flat = (h) => h.replace(/<!-- -->/g, '');
  const widget = (h) => { const i = h.indexOf('data-plan-widget='); return i < 0 ? '' : flat(h.slice(i, i + 2500)); };
  await db.query(`delete from "ManagerPlan"`);

  const factKop = (await marginByMonthFromDb(`l."assignedManagerId"=$1`, [aId])).byMonth.get(cur) ?? 0n;
  const fact = Number(factKop) / 100;
  let p = await page('/leads', A.cookie + '; sidebar_state=open');
  let w = widget(p.html);
  check('боковое меню менеджера: «План на <месяц>», маржа месяца из 300 000 ₽', w.startsWith('data-plan-widget="own"') && w.includes('План на ')
    && new RegExp(`data-plan-fact(?:="[^"]*")?>${rub(Math.round(fact))}</span>`).test(w) && w.includes(`из ${rub(300000)} ₽`), w.slice(0, 600));
  check('…процент и шкала', w.includes('data-plan-percent') && /data-plan-bar="(low|mid|done)"/.test(w) && w.includes(fact >= 300000 ? 'План выполнен' : `Осталось ${rub(Math.round(300000 - fact))} ₽`), w.slice(0, 900));
  p = await page('/leads', A.cookie);
  check('узкое меню — кольцо с процентом', p.html.includes('data-plan-widget="collapsed"'));

  let r = await action('setManagerPlan', [{ managerId: aId, fromMonth: cur, amount: 1 }], { cookie: A.cookie, path: '/analytics' });
  check('менеджер план не меняет', r.data?.ok === false && r.data.error === 'План меняет только администратор', JSON.stringify(r.data));
  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: cur, amount: 1 }], { path: '/analytics' });
  check('без входа — ничего', !r.data?.ok && (await db.query(`select count(*)::int n from "ManagerPlan"`)).rows[0].n === 0);
  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: cur, amount: 'много' }], { cookie: ADMIN, path: '/analytics' });
  check('сумма не число — нельзя', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: cur, amount: '' }], { cookie: ADMIN, path: '/analytics' });
  check('пустая сумма — нельзя (не «0»)', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: '2026-13', amount: 1 }], { cookie: ADMIN, path: '/analytics' });
  check('неверный месяц — нельзя', r.data?.ok === false, JSON.stringify(r.data));
  const admId = (await db.query(`select id from "User" where role='ADMIN' limit 1`)).rows[0].id;
  r = await action('setManagerPlan', [{ managerId: admId, fromMonth: cur, amount: 1 }], { cookie: ADMIN, path: '/analytics' });
  check('план только у менеджера', r.data?.ok === false && r.data.error === 'План бывает только у менеджера', JSON.stringify(r.data));

  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: cur, amount: '450 000' }], { cookie: ADMIN, path: '/analytics' });
  check('Admin поставил план 450 000 с текущего месяца', r.data?.ok === true && r.data.amount === 450000
    && Number((await db.query(`select amount from "ManagerPlan" where "managerId"=$1 and "fromMonth"=$2`, [aId, cur])).rows[0]?.amount) === 450000, JSON.stringify(r.data));
  w = widget((await page('/leads', A.cookie + '; sidebar_state=open')).html);
  check('…в меню менеджера — «из 450 000 ₽»', w.includes(`из ${rub(450000)} ₽`), w.slice(0, 600));
  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: next, amount: 500000 }], { cookie: ADMIN, path: '/analytics' });
  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: cur, amount: 460000 }], { cookie: ADMIN, path: '/analytics' });
  check('повтор на тот же месяц — перезаписывает', r.data?.ok === true && (await db.query(`select count(*)::int n from "ManagerPlan" where "managerId"=$1`, [aId])).rows[0].n === 2);

  const planCell = (h) => { const row = rowOf(flat(h), aId); const m = row.match(/data-m-plan="">[^]*?([\d\u00a0\s]+) ₽/); return m ? m[1].trim() : null; };
  const rowOf = (h, id) => { const i = h.indexOf(`data-manager-row="${id}"`); return i < 0 ? '' : h.slice(i, h.indexOf('</tr>', i)); };
  p = await page('/analytics', ADMIN);
  check('«По менеджерам»: колонки «План» и «Выполнение»', p.html.includes('>План</th>') && p.html.includes('>Выполнение</th>') && p.html.includes('data-plan-edit'));
  check('…текущий месяц — 460 000', planCell(p.html) === rub(460000), planCell(p.html));
  check('…следующий — 500 000', planCell((await page(`/analytics?period=${next}`, ADMIN)).html) === rub(500000));
  check('…через два месяца — тоже 500 000 (действует дальше)', planCell((await page(`/analytics?period=${shift(cur, 2)}`, ADMIN)).html) === rub(500000));
  check('…прошлый — стандарт 300 000', planCell((await page(`/analytics?period=${prev}`, ADMIN)).html) === rub(300000));
  check('…«За всё время» — без плана', !(await page('/analytics?period=all', ADMIN)).html.includes('>Выполнение</th>'));

  const active = (await db.query(`select id from "User" where role='MANAGER' and "isActive"`)).rows.map((x) => x.id);
  const teamPlan = 300000 * (active.length - (active.includes(aId) ? 1 : 0)) + (active.includes(aId) ? 460000 : 0);
  const totalFact = Number((await marginByMonthFromDb('true', [])).byMonth.get(cur) ?? 0n) / 100;
  const tf = flat(p.html.slice(p.html.indexOf('data-manager-totals')));
  check('«Итого»: план команды = сумма планов активных менеджеров', new RegExp(`data-mt-plan="">[^]*?${rub(teamPlan)} ₽`).test(tf), tf.slice(0, 900));
  w = widget((await page('/leads', ADMIN + '; sidebar_state=open')).html);
  check('боковое меню Admin — план команды и вся маржа месяца', w.startsWith('data-plan-widget="team"') && w.includes('План команды') && w.includes(`из ${rub(teamPlan)} ₽`) && w.includes(`>${rub(Math.round(totalFact))}</span>`), w.slice(0, 700));
  check('у менеджера в «Аналитике» плана других нет', !(await page('/analytics', A.cookie)).html.includes('data-plan-edit'));

  r = await action('setManagerPlan', [{ managerId: aId, fromMonth: cur, amount: null }], { cookie: ADMIN, path: '/analytics' });
  check('«Вернуть стандарт» — 300 000 с этого месяца', r.data?.ok === true && r.data.amount === 300000 && planCell((await page('/analytics', ADMIN)).html) === rub(300000));
  await db.query(`delete from "ManagerPlan"`);

  // «В отказ» — в меню «⋯» (0.19.2): отдельной кнопки в шапке нет.
  const lead = (await db.query(`select id from "Lead" where "assignedManagerId"=$1 limit 1`, [aId])).rows[0];
  p = await page('/leads/' + lead.id, A.cookie);
  const acts = p.html.slice(p.html.indexOf('data-lead-actions'), p.html.indexOf('data-lead-menu') + 200);
  check('«В отказ» убрана из шапки, есть меню «⋯»', p.status === 200 && p.html.includes('data-lead-menu') && !acts.includes('В отказ') && !p.html.includes('data-refuse-lead'), acts.slice(0, 300));
  const STATIC2 = path.resolve(APP, '../../static/chunks');
  const chunks = [];
  const walk2 = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk2(f); else if (f.endsWith('.js')) chunks.push(fs.readFileSync(f, 'utf8')); } };
  walk2(STATIC2);
  check('…пункт «В отказ» — в меню рядом с «Удалить лида»', chunks.some((t) => t.includes('data-refuse-lead') && t.includes('Удалить лида') && t.includes('В отказ')));
}

// ===========================================================================
console.log('\n▶ Безопасность 0.19.5: CSP, лимит входа на email, bcrypt 12');
{
  // CSP — пока «только сообщать».
  const h = await fetch(BASE + '/login');
  const csp = h.headers.get('content-security-policy-report-only') ?? '';
  check('CSP Report-Only на страницах: default-src, object-src, frame-ancestors, report-uri',
    ["default-src 'self'", "object-src 'none'", "frame-ancestors 'self'", "base-uri 'self'", 'report-uri /api/csp-report'].every((t) => csp.includes(t)), csp);
  check('…и ничего не блокирует (нет обязательного Content-Security-Policy)', !h.headers.get('content-security-policy'));
  check('…без unsafe-eval в продакшен-сборке', !csp.includes('unsafe-eval'));
  const rep = (body, type = 'application/csp-report') => fetch(BASE + '/api/csp-report', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': type }, body });
  let rr = await rep(JSON.stringify({ 'csp-report': { 'document-uri': BASE + '/leads', 'effective-directive': 'script-src-elem', 'blocked-uri': 'https://evil.example/x.js' } }));
  check('отчёт CSP без входа — 204 (не на страницу входа)', rr.status === 204, rr.status);
  rr = await rep(JSON.stringify([{ type: 'csp-violation', body: { documentURL: BASE + '/orders', effectiveDirective: 'img-src', blockedURL: 'data' } }]), 'application/reports+json');
  check('…формат Reporting API — тоже 204', rr.status === 204, rr.status);
  check('…мусор — 400', (await rep('не json')).status === 400);
  check('…больше 16 КБ — 413', (await rep(JSON.stringify({ 'csp-report': { x: 'a'.repeat(20000) } }))).status === 413);
  check('GET /api/csp-report без входа — не открывает ничего лишнего', [405, 307].includes((await fetch(BASE + '/api/csp-report', { redirect: 'manual' })).status));

  // Лимит на email со всех IP: 30 неудач — дальше закрыто, даже с нового IP.
  const ghost = `ghost-mail-${Date.now()}@detroid.ru`;
  for (let i = 1; i <= 30; i++) await login(ghost, 'wrong-pass-' + i);
  let g = await login(ghost, 'wrong-pass-x');
  check('30 неудач на один email с разных IP — вход для него закрыт с любого IP', /Слишком много неудачных попыток/.test(g.data?.error ?? ''), JSON.stringify(g.data));

  // Успешный вход сбрасывает счётчик email: 20 неудач + вход + 15 неудач + вход.
  const OLD_HASH = '$2a$10$Uw9nW1tyC9fTzStFEQGyZ.7HDNmBLcFOvXFyWOLPWwYX9v47DJVeq'; // CallsPass123, стоимость 10
  await db.query(`update "User" set "passwordHash"=$1 where email='calls-a@detroid.ru'`, [OLD_HASH]);
  for (let i = 1; i <= 20; i++) await login('calls-a@detroid.ru', 'wrong-' + i);
  g = await login('calls-a@detroid.ru', 'CallsPass123');
  check('20 неудач с разных IP — владелец всё ещё входит', !!g.cookie, JSON.stringify(g.data));
  const newHash = (await db.query(`select "passwordHash" h from "User" where email='calls-a@detroid.ru'`)).rows[0].h;
  check('bcrypt: старый хэш (10) пересчитан при входе на 12', newHash.startsWith('$2a$12$') || newHash.startsWith('$2b$12$'), newHash.slice(0, 7));
  for (let i = 1; i <= 15; i++) await login('calls-a@detroid.ru', 'wrong-again-' + i);
  g = await login('calls-a@detroid.ru', 'CallsPass123');
  check('успешный вход сбросил счётчик email (20 + 15 > 30, но вход есть)', !!g.cookie, JSON.stringify(g.data));
  check('…и с новым хэшем вход работает', !!(await login('calls-a@detroid.ru', 'CallsPass123')).cookie);
  const adminHash = (await db.query(`select "passwordHash" h from "User" where email='admin@detroid.ru'`)).rows[0].h;
  check('новые пароли — bcrypt 12 (смена пароля админа в тесте)', /^\$2[ab]\$12\$/.test(adminHash), adminHash.slice(0, 7));
}

// ===========================================================================
console.log('\n▶ 0.19.6: индексы, «Аналитика» за месяц, ключ телефона, перетаскивание одним запросом');
{
  const idx = (await db.query(`select indexname from pg_indexes where tablename in ('Order','Lead')`)).rows.map((x) => x.indexname);
  check('индексы: Order(createdAt), Lead(createdAt), Lead(phoneKey)', ['Order_createdAt_idx', 'Lead_createdAt_idx', 'Lead_phoneKey_idx'].every((n) => idx.includes(n)), idx.join(','));

  const ADM = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  const A = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  const B = (await login('calls-b@detroid.ru', 'CallsPass123')).cookie;
  const aId = (await db.query(`select id from "User" where email='calls-a@detroid.ru'`)).rows[0].id;
  const bId = (await db.query(`select id from "User" where email='calls-b@detroid.ru'`)).rows[0].id;

  // Месяцы переключателя считает БД — как раньше считал JS (по МСК).
  const mskMonth = (iso) => new Date(iso + 'Z').toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }).slice(0, 7);
  const optionsOf = (html) => { const i = html.indexOf('id="period-filter"'); return [...html.slice(i, html.indexOf('</select>', i)).matchAll(/<option value="(\d{4}-\d{2})"/g)].map((m) => m[1]); };
  const expectedPeriods = async () => {
    const rows = (await db.query(`select to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS') t from "Order" union all select to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS') from "Lead"`)).rows;
    const cur = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }).slice(0, 7);
    return [...new Set([cur, ...rows.map((r) => mskMonth(r.t))])].sort().reverse();
  };
  let exp = await expectedPeriods();
  let got = optionsOf((await page('/analytics?period=all', ADM)).html);
  check('месяцы переключателя «Аналитики» — из БД, те же, что по всем заявкам и лидам (МСК)', JSON.stringify(got) === JSON.stringify(exp), `${got.join(',')} vs ${exp.join(',')}`);

  // Граница месяца по МСК: 31.03.2025 21:30 UTC = 01.04.2025 00:30 МСК — это апрель.
  const ord = (await db.query(`select o.id, o."createdAt" t, o."leadId" from "Order" o order by o.number limit 1`)).rows[0];
  await db.query(`update "Order" set "createdAt"='2025-03-31 21:30:00' where id=$1`, [ord.id]);
  got = optionsOf((await page('/analytics?period=all', ADM)).html);
  const hasMarch = (await db.query(`select count(*)::int n from "Lead" where "createdAt" >= '2025-02-28' and "createdAt" < '2025-04-01'`)).rows[0].n > 0;
  check('заявка 01.04.2025 00:30 МСК — в месяце «апрель 2025», не в марте', got.includes('2025-04') && (hasMarch || !got.includes('2025-03')), got.join(','));
  let pa = await page('/analytics?period=2025-04', ADM);
  check('«Аналитика» за апрель 2025 (только заявки месяца из БД): в «Итого» — 1 заявка', /data-mt-count[^>]*>1</.test(pa.html), (pa.html.match(/data-mt-count[^>]*>[^<]*/) ?? [''])[0]);
  pa = await page('/analytics?period=2025-03', ADM);
  check('…а за март 2025 — 0 (запас в сутки не путает месяцы)', /data-mt-count[^>]*>0</.test(pa.html), (pa.html.match(/data-mt-count[^>]*>[^<]*/) ?? [''])[0]);
  await db.query(`update "Order" set "createdAt"=$2 where id=$1`, [ord.id, ord.t]);
  got = optionsOf((await page('/analytics?period=all', ADM)).html);
  exp = await expectedPeriods();
  check('…после возврата даты месяцы снова как по БД', JSON.stringify(got) === JSON.stringify(exp));

  // Ключ телефона.
  const keyOf = async (id) => (await db.query(`select "phoneKey" k from "Lead" where id=$1`, [id])).rows[0]?.k;
  let r = await action('createLead', [{ company: 'ООО «Ключ телефона»', phone: '+7 (912) 555-01-02' }], { cookie: A });
  const kl = r.data?.lead?.id;
  check('createLead: phoneKey = последние 10 цифр', r.data?.ok === true && (await keyOf(kl)) === '9125550102', JSON.stringify(r.data).slice(0, 200));
  r = await action('updateLead', [{ id: kl, phone: '8 912 555 01 03' }], { cookie: A, path: '/leads/' + kl });
  check('updateLead: phoneKey пересчитан вместе с телефоном', r.data?.ok === true && (await keyOf(kl)) === '9125550103');
  r = await action('updateLead', [{ id: kl, contactName: 'Иван' }], { cookie: A, path: '/leads/' + kl });
  check('правка без телефона phoneKey не трогает', r.data?.ok === true && (await keyOf(kl)) === '9125550103');
  r = await action('createLead', [{ company: 'ООО «Короткий номер»', phone: '12-34' }], { cookie: A });
  const shortId = r.data?.lead?.id;
  check('меньше 10 цифр — phoneKey ""', r.data?.ok === true && (await keyOf(shortId)) === '');
  // Старый лид (ключ ещё не посчитан) — находится и досчитывается.
  const old = (await db.query(`select id, company from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1`, [bId])).rows[0];
  const oldPhone = (await db.query(`select phone from "Lead" where id=$1`, [old.id])).rows[0].phone;
  await db.query(`update "Lead" set phone='+7 912 555-01-03', "phoneKey"=null where id=$1`, [old.id]);
  await db.query(`update "Lead" set "phoneKey"=null where id=$1`, [shortId]);
  const ov = (await action('checkLeadOverlap', [{ phone: '89125550103' }, null], { cookie: A, path: '/leads' })).data;
  const ids = (ov?.overlaps ?? []).filter((o) => o.field === 'phone').map((o) => o.leadId);
  check('пересечение по телефону: свой (по ключу) и старый чужой (ключ null) — оба найдены', ov?.ok === true && ids.includes(kl) && ids.includes(old.id), JSON.stringify(ov).slice(0, 300));
  check('…и ключи у старых записей досчитаны (тем же правилом)', (await keyOf(old.id)) === '9125550103' && (await keyOf(shortId)) === '' && Number((await db.query(`select count(*) from "Lead" where "phoneKey" is null`)).rows[0].count) === 0);
  await db.query(`update "Lead" set phone=$2, "phoneKey"=null where id=$1`, [old.id, oldPhone]);

  // Перетаскивание: один UPDATE только изменившихся, история в той же транзакции.
  const stages = (await db.query(`select id, name from "Stage" where "ownerId"=$1 order by position`, [aId])).rows;
  const colIds = async (sid) => (await db.query(`select id from "Lead" where "stageId"=$1 order by position, id`, [sid])).rows.map((x) => x.id);
  const src = (await db.query(`select "stageId" s from "Lead" where id=$1`, [kl])).rows[0].s;
  const dst = stages.find((x) => x.id !== src);
  r = await action('reorderLeads', [[{ stageId: src, ids: [kl, kl] }]], { cookie: A });
  check('один лид дважды — «Некорректные данные»', r.data?.ok === false && r.data.error === 'Некорректные данные', JSON.stringify(r.data));
  const srcIds = await colIds(src);
  await db.query(`update "Lead" set position = t.p from (select id, row_number() over (order by position, id) - 1 p from "Lead" where "stageId"=$1) t where "Lead".id = t.id`, [src]);
  const stamp = (await db.query(`select max("updatedAt") m from "Lead" where "stageId"=$1`, [src])).rows[0].m;
  await new Promise((res) => setTimeout(res, 20));
  r = await action('reorderLeads', [[{ stageId: src, ids: srcIds }]], { cookie: A });
  const stamp2 = (await db.query(`select max("updatedAt") m from "Lead" where "stageId"=$1`, [src])).rows[0].m;
  check('порядок не изменился — ничего не записано (updatedAt прежний)', r.data?.ok === true && String(stamp) === String(stamp2), `${stamp} / ${stamp2}`);
  const ev0 = Number((await db.query(`select count(*) from "LeadEvent" where "leadId"=$1`, [kl])).rows[0].count);
  const dstIds = await colIds(dst.id);
  r = await action('reorderLeads', [[{ stageId: src, ids: srcIds.filter((x) => x !== kl) }, { stageId: dst.id, ids: [kl, ...dstIds] }]], { cookie: A });
  const after = await colIds(dst.id);
  const pos = (await db.query(`select position from "Lead" where "stageId"=$1 order by position`, [dst.id])).rows.map((x) => x.position);
  check('перенос в другой этап: этап и порядок сохранены одним запросом', r.data?.ok === true && after[0] === kl && JSON.stringify(after) === JSON.stringify([kl, ...dstIds]) && pos.every((p, i) => p === i), JSON.stringify(r.data));
  const ev = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [kl])).rows[0];
  check('…в истории — смена этапа', Number((await db.query(`select count(*) from "LeadEvent" where "leadId"=$1`, [kl])).rows[0].count) === ev0 + 1 && JSON.stringify(ev.changes).includes(dst.name));
  r = await action('reorderLeads', [[{ stageId: dst.id, ids: [kl] }]], { cookie: B });
  check('чужого лида двигать нельзя (как раньше)', r.data?.ok === false, JSON.stringify(r.data));
  await action('deleteLead', [kl], { cookie: A });
  await action('deleteLead', [shortId], { cookie: A });
}

// ===========================================================================
console.log('\n▶ 0.19.8: миграции Prisma вместо db push');
{
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
  const cmd = (read('Dockerfile').match(/^CMD .*$/m) ?? [''])[0];
  check('Dockerfile: при запуске — prisma/migrate-db.ts, без db push', cmd.includes('npx tsx prisma/migrate-db.ts && npm run start') && !cmd.includes('db push'), cmd);
  const init = read('prisma/migrations/0_init/migration.sql');
  check('начальная миграция 0_init: все таблицы и индексы 0.19.6, provider postgresql',
    /provider = "postgresql"/.test(read('prisma/migrations/migration_lock.toml'))
    && ['CREATE TABLE "Lead"', 'CREATE TABLE "Order"', 'CREATE TABLE "CityAlias"', '"Lead_phoneKey_idx"', '"Order_createdAt_idx"'].every((x) => init.includes(x)));
  const mig = read('prisma/migrate-db.ts');
  check('переход старой базы: сверка со снимком 0_init, resolve --applied, затем migrate deploy',
    ['prisma/baseline.prisma', '--exit-code', '"resolve", "--applied"', '"migrate", "deploy"', 'prisma/prepare-db.ts'].every((x) => mig.includes(x)));
  const tables = (await db.query(`select count(*)::int n from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and table_name <> '_prisma_migrations'`)).rows[0].n;
  check('база стенда собрана из миграций: 16 таблиц, как в схеме', tables === (read('prisma/schema.prisma').match(/^model /gm) ?? []).length, String(tables));
}

console.log(`\nИтого: ${passed} ✅  ${failed} ❌`);
await db.end();
process.exit(failed ? 1 : 0);
