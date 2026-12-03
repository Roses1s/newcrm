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
const db = new pg.Client({ connectionString: DATABASE_URL.split('?')[0] });
await db.connect();

// --- карта имя действия -> id ---
const ACTIONS = {};
for (const f of ['login/page.js', '(dashboard)/leads/page.js', '(dashboard)/users/page.js', '(dashboard)/profile/page.js', '(dashboard)/orders/page.js', '(dashboard)/leads/[id]/page.js']) {
  const src = fs.readFileSync(`${APP}/${f}`, 'utf8');
  for (const m of src.matchAll(/"?([0-9a-f]{40})"?:\(\)=>Promise\.resolve\(\)\.then\([\w$]+\.bind\([\w$]+,\d+\)\)\.then\([\w$]+=>[\w$]+\.([\w$]+)\)/g)) {
    ACTIONS[m[2]] = m[1];
  }
}
const need = ['login', 'updateProfile', 'changePassword', 'createUser', 'updateUser', 'resetUserPassword', 'setUserActive', 'deleteUser', 'createLead', 'updateLead', 'deleteLead', 'reorderLeads', 'addComment', 'setLeadStage', 'createOrder', 'updateOrder', 'setOrderStatus', 'deleteOrder'];
const missing = need.filter((n) => !ACTIONS[n]);
if (missing.length) console.log('⚠️  не найдены id действий:', missing.join(', '));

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

async function login(email, password) {
  const fd = new FormData();
  fd.append('1_email', email);
  fd.append('1_password', password);
  fd.append('0', '["$K1"]');
  const res = await fetch(BASE + '/login', {
    method: 'POST', redirect: 'manual',
    headers: { 'Next-Action': ACTIONS.login, Accept: 'text/x-component' },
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

const lo = await page('/api/auth/logout', ADMIN);
check('/api/auth/logout → 303 на /login', lo.status === 303 && lo.location === '/login', `${lo.status} ${lo.location}`);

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
    const leaked = foreign.filter((l) => pc.html.includes(l.phone) || (l.contactName && pc.html.includes(l.contactName)));
    check('«Клиенты»: телефоны и контакты чужих клиентов не попадают в браузер', leaked.length === 0,
      leaked.map((l) => l.company).join(', '));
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
    status: 'NEW', loadingAddress: 'Москва, Складская 1', unloadingAddress: 'Тула, Заводская 2',
    loadingDate: '2026-12-10', unloadingDate: '2026-12-11', cargo: 'Палеты', weightTons: 10,
    volumeM3: null, vehicleType: 'Тент 20 т', clientRate: 80000, carrierRate: 65000,
    carrierName: 'ИП Петров', driverName: 'Сергей', driverPhone: '+7 900 111-22-33',
    vehiclePlate: 'А001АА 77', comment: 'Тест',
  };
  let o = await action('createOrder', [greb.id, { ...input, loadingAddress: '  ' }], { cookie: MGR1o, path: '/orders' });
  check('без адреса загрузки — ошибка', o.data?.error === 'Укажите адрес загрузки («Откуда»)', JSON.stringify(o.data));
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

  o = await action('updateOrder', [created.id, { ...input, clientRate: 90000, driverName: 'Иван', status: 'ASSIGNED' }], { cookie: MGR1o, path: '/orders' });
  check('редактирование заявки', o.data?.ok === true && o.data.order.clientRate === 90000 && o.data.order.driverName === 'Иван' && o.data.order.status === 'ASSIGNED', JSON.stringify(o.data));
  o = await action('updateOrder', [created.id, input], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не редактирует', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'IN_TRANSIT'], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не меняет статус', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'IN_TRANSIT'], { cookie: MGR1o, path: '/orders' });
  check('смена статуса', o.data?.ok === true && o.data.order.status === 'IN_TRANSIT', JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'IN_TRANSIT'], { cookie: ADMIN, path: '/orders' });
  check('админ меняет статус любой заявки', o.data?.ok === true, JSON.stringify(o.data));

  p1 = await page('/clients', ADMIN);
  check('админ видит всех клиентов', p1.html.includes(GREB) && p1.html.includes('СтройГрупп'));
  p1 = await page('/leads/' + greb.id, MGR1o);
  check('карточка клиента с его заявками', p1.status === 200 && p1.html.includes('Заявки клиента') && p1.html.includes('Тула, Заводская 2'), p1.status);
  p1 = await page('/leads/' + greb.id, MGR2o);
  check('чужой менеджер не видит заявки клиента', p1.html.includes('Нет доступа к карточке клиента') && !p1.html.includes('Тула, Заводская 2'));
  p1 = await page('/leads', MGR1o);
  check('на доске видно число заявок по лиду', p1.html.includes('Заявок: '));

  o = await action('deleteLead', [greb.id], { cookie: MGR1o });
  check('лид с заявками удалить нельзя', o.data?.ok === false && String(o.data.error).includes('заявки'), JSON.stringify(o.data));
  o = await action('deleteOrder', [created.id], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не удаляет заявку', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('deleteOrder', [created.id], { cookie: MGR1o, path: '/orders' });
  check('удаление заявки', o.data?.ok === true, JSON.stringify(o.data));
  p1 = await page('/clients', MGR1o);
  check('после удаления заявки клиент остаётся в базе', p1.html.includes(GREB));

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
  const l = (await db.query(`select id, company, phone, stage from "Lead" where company='ООО «ТрансЛогистик»'`)).rows[0];
  const cm = (await db.query('select text from "Comment" where "leadId"=$1 order by "createdAt" limit 1', [l.id])).rows[0];
  let pl = await page('/leads/' + l.id, MGR1p);
  check('страница лида открывается', pl.status === 200, pl.status);
  check('слева — информация о клиенте', pl.html.includes('Информация о клиенте') && pl.html.includes(l.phone));
  check('справа — чаттер с историей', pl.html.includes('Лог примечания') && pl.html.includes('Запишите внутреннюю записку') && (!cm || pl.html.includes(cm.text.slice(0, 20))));
  check('под информацией — заявки клиента', pl.html.includes('Заявки клиента') && pl.html.includes('Нижний Новгород'));
  check('кнопка «Назад» ведёт на доску', pl.html.includes('href="/leads"'));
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

  const lastPos = Number((await db.query(`select count(*) from "Lead" where stage='LPR'`)).rows[0].count);
  r2 = await action('setLeadStage', [l.id, 'LPR'], { cookie: MGR1p, path: '/leads/' + l.id });
  const after = (await db.query('select stage, position from "Lead" where id=$1', [l.id])).rows[0];
  check('смена этапа со страницы лида (в конец колонки)', r2.data?.ok === true && after.stage === 'LPR' && after.position === lastPos,
    JSON.stringify({ r: r2.data, after, lastPos }));
  const ev = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
  check('смена этапа записана в историю', ev?.changes?.[0]?.field === 'Этап' && ev.changes[0].to === 'Вышел на ЛПР', JSON.stringify(ev));
  r2 = await action('setLeadStage', [l.id, 'HACK'], { cookie: MGR1p, path: '/leads/' + l.id });
  check('неизвестный этап — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('setLeadStage', [l.id, 'NEW'], { cookie: MGR2p, path: '/leads/' + l.id });
  check('чужой менеджер не меняет этап', r2.data?.ok === false, JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('на странице новый комментарий', pl.html.includes('Созвонились, ждём заявку на январь'));
  await action('setLeadStage', [l.id, l.stage], { cookie: MGR1p, path: '/leads/' + l.id });

  console.log('\n▶ Чаттер: история изменений и файлы');
  const full = (await db.query('select * from "Lead" where id=$1', [l.id])).rows[0];
  const base = { id: l.id, company: full.company, contactName: full.contactName, phone: full.phone, dealAmount: full.dealAmount,
    stage: full.stage, route: full.route, cargoType: full.cargoType, budget: full.budget };
  r2 = await action('updateLead', [{ ...base, phone: '+7 999 111-22-33', route: 'Москва → Тверь', nextCallDate: '2027-01-10' }], { cookie: MGR1p, path: '/leads/' + l.id });
  const ev2 = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
  const fields = (ev2?.changes ?? []).map((c) => c.field);
  check('изменение полей → одна запись с изменениями', r2.data?.ok === true && r2.data.lead.nextCallDate === '2027-01-10'
    && fields.length === 3 && fields.includes('Телефон') && fields.includes('Маршрут') && fields.includes('Дата следующего звонка'), JSON.stringify(ev2));
  check('значения в истории в человеческом виде', ev2?.changes?.find((c) => c.field === 'Дата следующего звонка')?.to === '10.01.2027'
    && ev2.changes.find((c) => c.field === 'Телефон')?.from === full.phone);
  const evCount = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count);
  r2 = await action('updateLead', [{ ...base, phone: '+7 999 111-22-33', route: 'Москва → Тверь', nextCallDate: '2027-01-10' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('сохранение без изменений не пишет историю', r2.data?.ok === true && Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count) === evCount);
  r2 = await action('updateLead', [{ ...base, nextCallDate: '2027-02-30' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('некорректная дата звонка — ошибка', r2.data?.ok === false && String(r2.data.error).includes('Дата следующего звонка'), JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('дата звонка на странице лида', pl.html.includes('Дата следующего звонка') && pl.html.includes('10.01.2027') && pl.html.includes('Звонок: '));
  check('история в чаттере (поле, новое значение)', pl.html.includes('Москва → Тверь') && pl.html.includes('Телефон') && pl.html.includes('data-kind="event"'));
  check('разделитель по дням', /\d{1,2} [а-я]+ \d{4} г\./.test(pl.html));
  // вернуть исходные данные
  await action('updateLead', [{ ...base, nextCallDate: null }], { cookie: MGR1p, path: '/leads/' + l.id });

  // Перетаскивание на доске в другую колонку → запись «Этап».
  const target = full.stage === 'WAITING' ? 'NEW' : 'WAITING';
  const srcIds = (await db.query('select id from "Lead" where stage=$1 and "assignedManagerId"=$2 and id<>$3 order by position', [full.stage, m1, l.id])).rows.map((x) => x.id);
  const dstIds = (await db.query('select id from "Lead" where stage=$1 and "assignedManagerId"=$2 order by position', [target, m1])).rows.map((x) => x.id);
  r2 = await action('reorderLeads', [[{ stage: full.stage, ids: srcIds }, { stage: target, ids: [l.id, ...dstIds] }]], { cookie: MGR1p });
  const ev3 = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
  const ev3count = Number((await db.query(`select count(*) from "LeadEvent" where "leadId" = any($1) and "createdAt" > now() - interval '5 seconds'`, [dstIds.length ? dstIds : ['-']])).rows[0].count);
  check('перетаскивание в другую колонку → запись «Этап»', r2.data?.ok === true && ev3?.changes?.[0]?.field === 'Этап', JSON.stringify(ev3));
  check('перестановка внутри колонки историю не пишет', ev3count === 0, ev3count);
  await action('reorderLeads', [[{ stage: target, ids: dstIds }, { stage: full.stage, ids: [...srcIds.slice(0, full.position), l.id, ...srcIds.slice(full.position)] }]], { cookie: MGR1p });

  check('создание заявки записано в историю', Number((await db.query(`select count(*) from "LeadEvent" where text like 'Создана заявка №%'`)).rows[0].count) > 0);
  check('смена статуса заявки записана в историю', Number((await db.query(`select count(*) from "LeadEvent" where changes::text like '%Статус заявки №%'`)).rows[0].count) > 0);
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
r = await action('setUserActive', [{ id: m1, active: false, transferToId: m2 }], { cookie: ADMIN, path: '/users' });
check(`отключение + передача ${m1Leads} лидов`, r.data?.ok === true && r.data.transferred === m1Leads && r.data.user.isActive === false, JSON.stringify(r.data));
const m2LeadsAfter = Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [m2])).rows[0].count);
check('лиды в БД у нового менеджера', m2LeadsAfter === m2LeadsBefore + m1Leads, `${m2LeadsBefore} → ${m2LeadsAfter}`);
check(`передача лидов записана в историю (${m1Leads})`, Number((await db.query(`select count(*) from "LeadEvent" where changes::text like '%Ответственный%' and "createdAt" > now() - interval '30 seconds'`)).rows[0].count) === m1Leads);
check(`заявки (${m1Orders}) перешли вместе с лидами`, m1Orders > 0 && (await ordersOf(m2)) === m2OrdersBefore + m1Orders && (await ordersOf(m1)) === 0);
p = await page('/leads', MGR1);
check('сессия отключённого завершена', p.status === 307, `${p.status} ${p.location}`);
const l1 = await login('manager1@detroid.ru', 'manager123');
check('отключённый не может войти', !l1.cookie && String(l1.data?.error).includes('отключена'), JSON.stringify(l1.data));

r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', stage: 'NEW', assignedManagerId: m1 }], { cookie: ADMIN });
check('нельзя назначить лид отключённому', r.data?.error === 'Менеджер отключён — выберите другого', JSON.stringify(r.data));
r = await action('createLead', [{ company: 'ООО «Тест-Груз»', phone: '+7 900 000-00-00', dealAmount: 120000, stage: 'NEW', assignedManagerId: m3 }], { cookie: ADMIN });
check('лид новому менеджеру', r.data?.ok === true && r.data.lead.assignedManager.id === m3, JSON.stringify(r.data));
const newLeadId = r.data?.lead?.id;
r = await action('updateLead', [{ id: newLeadId, company: 'ООО «Тест-Груз»', phone: '+7 900 000-00-00', stage: 'CALLBACK', assignedManagerId: m1 }], { cookie: ADMIN });
check('нельзя переназначить на отключённого', r.data?.error === 'Менеджер отключён — выберите другого', JSON.stringify(r.data));
r = await action('updateLead', [{ id: newLeadId, company: 'ООО «Тест-Груз»', phone: '+7 900 000-00-00', stage: 'CALLBACK', assignedManagerId: m3 }], { cookie: ADMIN });
check('редактирование лида (смена этапа)', r.data?.ok === true && r.data.lead.stage === 'CALLBACK', JSON.stringify(r.data));

r = await action('reorderLeads', [[{ stage: 'NEW', ids: [newLeadId] }]], { cookie: MGR2 });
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
check('меню развёрнуто по умолчанию + версия 0.7', p.html.includes('data-collapsed="false"') && p.html.includes('Версия <!-- -->0.7'));
p = await page('/leads', ADMIN + '; sidebar_collapsed=1');
check('свёрнутое меню берётся из cookie (без мигания)', p.html.includes('data-collapsed="true"'));
check('кнопка мобильного меню', p.html.includes('aria-label="Открыть меню"'));
const loginHtml = (await page('/login')).html;
check('на странице входа нет «логистическая компания»', !loginHtml.includes('логистическая компания') && !loginHtml.includes('Детройд'));
p = await page('/leads?manager=' + m3, ADMIN);
check('чип «Доска: ФИО» на доске менеджера', p.html.includes('Доска: ') && p.html.includes('Пётр Новиков-Старший') && p.html.includes('Вернуться ко всем менеджерам'));
p = await page('/orders', ADMIN);
check('в «Заявках» нет поиска доски в шапке', p.status === 200 && !p.html.includes('aria-label="Поиск лидов"'));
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
p = await page('/leads', MGR2d);
check('сессия удалённого не работает', p.status === 307, `${p.status} ${p.location}`);
p = await page('/leads?manager=' + m2, ADMIN);
check('ссылка на доску удалённого → все доски', p.status === 307 && p.location === '/leads', `${p.status} ${p.location}`);
p = await page('/users', ADMIN);
check('/users без удалённых', p.status === 200 && !p.html.includes('manager2@detroid.ru') && p.html.includes('Удалить сотрудника'));
const MGR3d = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
p = await page('/leads', MGR3d);
check(`новый владелец видит переданные лиды (${m3Name})`, p.status === 200 && p.html.includes('СтройГрупп'), p.status);

console.log(`\nИтого: ${passed} ✅  ${failed} ❌`);
await db.end();
process.exit(failed ? 1 : 0);
