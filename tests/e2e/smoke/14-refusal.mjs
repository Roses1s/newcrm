// Автотест, часть 14: 0.19.1: отказ / проигрыш.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { BASE, action, check, db, login, page } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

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
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' });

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
