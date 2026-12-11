// Автотест, часть 23: 0.19.14 — время CRM — Челябинск (UTC+5); время «Даты
// заявки» можно менять (шапка, карточка «Маршрут», окно новой заявки).
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, action, check, db, login, page } from '../lib.mjs';

console.log('\n▶ 0.19.14: время Челябинска, время «Даты заявки»');
{
  const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const TZ = 'Asia/Yekaterinburg';
  const crmDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: TZ });
  const crmTime = (d) => new Date(d).toLocaleTimeString('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const daysAgo = (n) => crmDay(Date.now() - n * 86400000);
  const FUTURE = 'Дата и время заявки не могут быть позже текущего момента';

  // --- Часовой пояс — в одном месте, московского времени в коде не осталось.
  const utils = src('src/lib/utils.ts');
  check('APP_TIME_ZONE = Asia/Yekaterinburg (Челябинск), смещение +5 ч — рядом', utils.includes('export const APP_TIME_ZONE = "Asia/Yekaterinburg";') && utils.includes('export const APP_TZ_OFFSET_MIN = 5 * 60;'));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(path.join(ROOT, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));
  const moscow = files.filter((f) => /Europe\/Moscow|MSK_OFFSET/.test(fs.readFileSync(f, 'utf8')));
  check('в коде нет Europe/Moscow и смещения МСК', moscow.length === 0, moscow.join(', '));
  const msk = files.filter((f) => !f.endsWith('dadata-core.ts') && /МСК/.test(fs.readFileSync(f, 'utf8')));
  check('«МСК» в коде осталось только у суток DaData', msk.length === 0, msk.join(', '));
  const nowParts = (await db.query(`select to_char(now() at time zone '${TZ}', 'YYYY-MM-DD') d`)).rows[0].d;
  check('сегодня по Челябинску — то же в Node и в Postgres', nowParts === daysAgo(0), `${nowParts} vs ${daysAgo(0)}`);

  const M = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  const B = (await login('calls-b@detroid.ru', 'CallsPass123')).cookie;
  let r = await action('createLead', [{ company: 'ООО «Время заявки»', phone: '+7 900 019-14-01' }], { cookie: M });
  const leadId = r.data?.lead?.id;
  const base = {
    status: 'NEW', loadingStops: [{ city: 'Челябинск' }], unloadingStops: [{ city: 'Екатеринбург' }],
    loadingDate: null, unloadingDate: null, cargo: null, weightTons: null, volumeM3: null, vehicleType: null, clientRate: 1000, carrierRate: 800,
  };
  const inDb = async (id) => (await db.query(`select to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}', 'YYYY-MM-DD HH24:MI:SS.MS') t from "Order" where id=$1`, [id])).rows[0]?.t;

  // --- Окно новой заявки: день + время.
  r = await action('createOrder', [leadId, { ...base, createdAt: daysAgo(2), createdTime: '09:30' }], { cookie: M, path: '/orders' });
  const order = r.data?.order;
  check('новая заявка с датой и временем — ровно это время по Челябинску, секунды 0', r.data?.ok === true && (await inDb(order.id)) === `${daysAgo(2)} 09:30:00.000`, `${JSON.stringify(r.data).slice(0, 160)} ${order && (await inDb(order.id))}`);
  r = await action('createOrder', [leadId, { ...base, createdAt: daysAgo(1) }], { cookie: M, path: '/orders' });
  const noTime = r.data?.order;
  check('без времени — текущее время суток (как раньше)', r.data?.ok === true && crmDay(noTime.createdAt) === daysAgo(1) && Math.abs(new Date(noTime.createdAt).getTime() + 86400000 - Date.now()) < 120000, noTime?.createdAt);
  for (const bad of ['25:00', '9:30', '12:60', 930, '12:30:15']) {
    r = await action('createOrder', [leadId, { ...base, createdAt: daysAgo(1), createdTime: bad }], { cookie: M, path: '/orders' });
    check(`некорректное время ${JSON.stringify(bad)} — ошибка`, r.data?.error === 'Некорректное время заявки — ЧЧ:ММ', JSON.stringify(r.data).slice(0, 160));
  }
  const nowT = crmTime(Date.now());
  if (nowT < '23:58') {
    const later = crmTime(Date.now() + 2 * 60000);
    r = await action('createOrder', [leadId, { ...base, createdAt: daysAgo(0), createdTime: later }], { cookie: M, path: '/orders' });
    check('новая заявка: время позже текущего момента — ошибка', r.data?.error === FUTURE, JSON.stringify(r.data).slice(0, 160));
  }
  if (nowT > '00:01') {
    r = await action('createOrder', [leadId, { ...base, createdAt: daysAgo(0), createdTime: '00:00' }], { cookie: M, path: '/orders' });
    check('новая заявка: сегодня 00:00 — можно', r.data?.ok === true && (await inDb(r.data.order.id)) === `${daysAgo(0)} 00:00:00.000`, JSON.stringify(r.data).slice(0, 160));
    if (r.data?.order) await action('deleteOrder', [r.data.order.id], { cookie: M, path: '/orders' });
  }

  // --- Страница заявки: setOrderCreatedAt(день, время).
  const events = async () => Number((await db.query('select (select count(*) from "LeadEvent" where "orderId"=$1) + (select count(*) from "LeadEvent" where "leadId"=$2) n', [order.id, leadId])).rows[0].n);
  const ev0 = await events();
  r = await action('setOrderCreatedAt', [order.id, daysAgo(3), '14:05'], { cookie: M, path: `/orders/${order.number}` });
  check('на странице заявки меняются день и время', r.data?.ok === true && (await inDb(order.id)) === `${daysAgo(3)} 14:05:00.000` && crmTime(r.data.order.createdAt) === '14:05', JSON.stringify(r.data).slice(0, 160));
  r = await action('setOrderCreatedAt', [order.id, daysAgo(3), '08:15'], { cookie: M, path: `/orders/${order.number}` });
  check('только время (день тот же) — меняется', r.data?.ok === true && (await inDb(order.id)) === `${daysAgo(3)} 08:15:00.000`, JSON.stringify(r.data).slice(0, 160));
  r = await action('setOrderCreatedAt', [order.id, daysAgo(4)], { cookie: M, path: `/orders/${order.number}` });
  check('только день — время суток прежнее (08:15)', r.data?.ok === true && (await inDb(order.id)) === `${daysAgo(4)} 08:15:00.000`, JSON.stringify(r.data).slice(0, 160));
  r = await action('setOrderCreatedAt', [order.id, daysAgo(4), null], { cookie: M, path: `/orders/${order.number}` });
  check('время null — как без времени', r.data?.ok === true && (await inDb(order.id)) === `${daysAgo(4)} 08:15:00.000`, JSON.stringify(r.data).slice(0, 160));
  check('смена даты и времени не пишется в чаттеры', (await events()) === ev0, `${ev0} → ${await events()}`);
  if (nowT < '23:58') {
    r = await action('setOrderCreatedAt', [order.id, daysAgo(0), crmTime(Date.now() + 2 * 60000)], { cookie: M, path: `/orders/${order.number}` });
    check('время позже текущего момента — ошибка, заявка не меняется', r.data?.error === FUTURE && (await inDb(order.id)) === `${daysAgo(4)} 08:15:00.000`, JSON.stringify(r.data).slice(0, 160));
  }
  r = await action('setOrderCreatedAt', [order.id, daysAgo(1), '23:59'], { cookie: M, path: `/orders/${order.number}` });
  check('вчера 23:59 — можно', r.data?.ok === true && (await inDb(order.id)) === `${daysAgo(1)} 23:59:00.000`, JSON.stringify(r.data).slice(0, 160));
  r = await action('setOrderCreatedAt', [order.id, daysAgo(1), '7:00'], { cookie: M, path: `/orders/${order.number}` });
  check('некорректное время на странице — ошибка', r.data?.error === 'Некорректное время заявки — ЧЧ:ММ', JSON.stringify(r.data).slice(0, 160));
  r = await action('setOrderCreatedAt', [order.id, daysAgo(1), '10:00'], { cookie: B, path: `/orders/${order.number}` });
  check('чужой менеджер не меняет время', r.data?.error === 'Нет доступа к этой заявке', JSON.stringify(r.data).slice(0, 160));
  const ADM = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  r = await action('setOrderCreatedAt', [order.id, daysAgo(2), '11:45'], { cookie: ADM, path: `/orders/${order.number}` });
  check('Admin меняет время', r.data?.ok === true && (await inDb(order.id)) === `${daysAgo(2)} 11:45:00.000`, JSON.stringify(r.data).slice(0, 160));

  // --- Страница: шапка и карточка «Маршрут» показывают время.
  const pg = await page(`/orders/${order.number}`, M);
  const flat = pg.html.replace(/<!-- -->/g, '');
  const sub = flat.slice(flat.indexOf('data-order-subtitle'), flat.indexOf('data-order-subtitle') + 1500);
  check('шапка: «Создана …, 11:45» — время по Челябинску', /<button[^>]*data-order-created[^>]*>Создана [^<]*11:45</.test(sub), sub.slice(0, 400));
  const route = flat.slice(flat.indexOf('data-order-section="Маршрут"'));
  const dateRow = route.slice(route.indexOf('data-row="Дата заявки"'), route.indexOf('data-row="Город загрузки"'));
  const timeInput = (dateRow.match(/<input[^>]*aria-label="Время заявки"[^>]*>/) ?? [''])[0];
  check('карточка «Маршрут»: «Дата заявки» — день и время (поле time)', new RegExp(`aria-label="Дата заявки"[^>]*value="${daysAgo(2)}"`).test(dateRow) && timeInput.includes('type="time"') && timeInput.includes('value="11:45"'), dateRow.slice(0, 600));
  const list = (await page('/orders', M)).html.replace(/<!-- -->/g, '');
  const at = list.indexOf(`data-order-row="${order.number}"`);
  const row = at < 0 ? '' : list.slice(at, list.indexOf('</tr>', at));
  check('список «Заявки» — по-прежнему только дата', row.includes(daysAgo(2).split('-').reverse().join('.')) && !row.includes('11:45'), row.slice(0, 300));

  // --- Окно новой заявки и черновик: поле времени.
  const dialog = src('src/components/orders/order-form-dialog.tsx');
  check('окно новой заявки: поле «Время заявки» рядом с «Датой создания», пусто — текущее', /type="time"[\s\S]{0,120}value=\{createdTime\}/.test(dialog) && dialog.includes('aria-label="Время заявки"') && dialog.includes('createdTime: createdTime || null'));
  const draft = src('src/lib/order-draft.ts');
  check('черновик формы хранит время, «Очистить форму» — пусто', /createdTime: "",/.test(draft) && draft.includes('createdTime: str(f.createdTime)'));
  const header = src('src/components/orders/order-page/header.tsx');
  check('шапка: поле времени, сменили только день — время не передаётся', header.includes('aria-label="Время заявки"') && header.includes('timeChanged ? draftTime : null'));

  for (const o of [order, noTime]) if (o) await action('deleteOrder', [o.id], { cookie: M, path: `/orders/${o.number}` });
  await action('deleteLead', [leadId], { cookie: M });
}
