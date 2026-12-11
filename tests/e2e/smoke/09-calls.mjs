// Автотест, часть 09: 0.17.0: «Звонки».
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { APP, action, check, db, login, page, userId } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

// Общие для блоков этой части переменные ответа и страницы.
let r;

// 0.17.0: «Звонки» — лиды с датой следующего звонка по группам, счётчик в
// меню (сегодня + просрочено), быстрый перенос и «Снять» (через updateLead).
console.log('\n▶ 0.17.0: «Звонки»');
{
  const crmToday = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' });
  const plus = (n) => { const d = new Date(crmToday + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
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
  const today = await lead(A.cookie, 'Звонок Сегодня', crmToday);
  const tomorrow = await lead(A.cookie, 'Звонок Завтра', plus(1));
  const later = await lead(A.cookie, 'Звонок Позже', plus(30));
  const none = await lead(A.cookie, 'Звонок Без Даты', null);
  const foreign = await lead(B.cookie, 'Звонок Чужой', crmToday);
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
  const adminDue = Number((await db.query(`select count(*) from "Lead" where "nextCallDate" <= $1::date`, [crmToday])).rows[0].count);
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
