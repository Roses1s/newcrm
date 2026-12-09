// Автотест, часть 15: 0.19.2: план менеджера по марже.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { APP, action, check, db, login, marginByMonthFromDb, mskMonth, page, userId } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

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
