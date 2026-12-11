// Автотест, часть 10: 0.17.1: «Аналитика → По менеджерам».
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { check, db, kopText, login, marginByMonthFromDb, crmMonth, page, userId } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

// 0.17.1: «Аналитика → По менеджерам» (только Admin). Заявки и лиды — за
// текущим менеджером клиента; маржа — «по месяцам»; «Итого» = итог периода.
console.log('\n▶ 0.17.1: «Аналитика → По менеджерам»');
{
  const rowOf = (html, id) => { const i = html.indexOf(`data-manager-row="${id}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</tr>', i)); };
  const cell = (html, attr) => { const m = html.match(new RegExp(`${attr}(?:="[^"]*")?>([^<]*)`)); return m ? m[1] : null; };
  const money = (kop) => `${kopText(kop)}`;
  const curMonth = crmMonth(new Date());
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
  const top = (await db.query(`select to_char((o."createdAt" at time zone 'UTC') at time zone 'Asia/Yekaterinburg', 'YYYY-MM') m, count(*) c from "Order" o group by 1 order by 2 desc, 1 desc limit 1`)).rows[0];
  p = await page('/analytics?period=' + top.m, ADMIN);
  const monthRow = (() => { const i = p.html.indexOf(`data-month-row="${top.m}"`); return p.html.slice(i, p.html.indexOf('</tr>', i)); })();
  check(`месяц ${top.m}: «Итого» маржи = строка месяца в таблице выше (${money(all.byMonth.get(top.m))})`,
    cell(p.html, 'data-mt-margin') === money(all.byMonth.get(top.m)) && cell(monthRow, 'data-month-margin') === money(all.byMonth.get(top.m)) && cell(p.html, 'data-mt-count') === top.c,
    `${cell(p.html, 'data-mt-margin')} / ${cell(monthRow, 'data-month-margin')}`);
  const someOwner = (await db.query(`select l."assignedManagerId" id from "Order" o join "Lead" l on l.id=o."leadId" where to_char((o."createdAt" at time zone 'UTC') at time zone 'Asia/Yekaterinburg', 'YYYY-MM')=$1 limit 1`, [top.m])).rows[0].id;
  const ownerMonth = (await marginByMonthFromDb(`l."assignedManagerId"=$1`, [someOwner])).byMonth.get(top.m) ?? 0n;
  check('месяц: маржа менеджера за месяц — как в БД', cell(rowOf(p.html, someOwner), 'data-m-margin') === money(ownerMonth), `${cell(rowOf(p.html, someOwner), 'data-m-margin')} vs ${money(ownerMonth)}`);
  check('клик по менеджеру — его «Заявки» за месяц', rowOf(p.html, someOwner).includes(`href="/orders?manager=${someOwner}&amp;month=${top.m}"`));
  p = await page('/analytics?period=2026-13', ADMIN);
  check('некорректный период — текущий месяц', p.status === 200 && new RegExp(`<option value="${curMonth}" selected=""`).test(p.html));
  p = await page('/analytics?period=2020-05', ADMIN);
  check('месяц без данных — в списке, нули в «Итого»', p.html.includes('<option value="2020-05" selected="">') && cell(p.html, 'data-mt-count') === '0');
}
