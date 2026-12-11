// Автотест, часть 17: 0.19.6: индексы, «Аналитика» за месяц, ключ телефона, перетаскивание.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { action, check, db, login, page } from '../lib.mjs';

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

  // Месяцы переключателя считает БД — как раньше считал JS (по времени CRM — Челябинск).
  const crmMonth = (iso) => new Date(iso + 'Z').toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' }).slice(0, 7);
  const optionsOf = (html) => { const i = html.indexOf('id="period-filter"'); return [...html.slice(i, html.indexOf('</select>', i)).matchAll(/<option value="(\d{4}-\d{2})"/g)].map((m) => m[1]); };
  const expectedPeriods = async () => {
    const rows = (await db.query(`select to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS') t from "Order" union all select to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS') from "Lead"`)).rows;
    const cur = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' }).slice(0, 7);
    return [...new Set([cur, ...rows.map((r) => crmMonth(r.t))])].sort().reverse();
  };
  let exp = await expectedPeriods();
  let got = optionsOf((await page('/analytics?period=all', ADM)).html);
  check('месяцы переключателя «Аналитики» — из БД, те же, что по всем заявкам и лидам (время CRM)', JSON.stringify(got) === JSON.stringify(exp), `${got.join(',')} vs ${exp.join(',')}`);

  // Граница месяца по времени CRM: 31.03.2025 19:30 UTC = 01.04.2025 00:30 по Челябинску — это апрель.
  const ord = (await db.query(`select o.id, o."createdAt" t, o."leadId" from "Order" o order by o.number limit 1`)).rows[0];
  await db.query(`update "Order" set "createdAt"='2025-03-31 19:30:00' where id=$1`, [ord.id]);
  got = optionsOf((await page('/analytics?period=all', ADM)).html);
  const hasMarch = (await db.query(`select count(*)::int n from "Lead" where "createdAt" >= '2025-02-28' and "createdAt" < '2025-04-01'`)).rows[0].n > 0;
  check('заявка 01.04.2025 00:30 по Челябинску — в месяце «апрель 2025», не в марте', got.includes('2025-04') && (hasMarch || !got.includes('2025-03')), got.join(','));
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
