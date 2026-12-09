// Автотест, часть 07: Шаг C: лента по 50 записей, удалённые колонки.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { BASE, action, check, db, login, page } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

// Общие для блоков этой части переменные ответа и страницы.
let p, r;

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
