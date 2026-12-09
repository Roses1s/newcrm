// Автотест, часть 19: 0.19.10 — выход с чужого сайта, удаление записей строго в своём
// чаттере, журнал удалений (AUDIT), копия файлов в deploy.sh, chown в entrypoint.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { BASE, ROOT, action, check, db, login, page } from '../lib.mjs';

console.log('\n▶ 0.19.10: выход с чужого сайта, удаление в своём чаттере, журнал удалений');
{
  // --- 3.4: GET /api/auth/logout с чужого сайта не завершает действующую сессию.
  const logout = (cookie, site) => fetch(BASE + '/api/auth/logout', { redirect: 'manual', headers: { Cookie: cookie, ...(site ? { 'Sec-Fetch-Site': site } : {}) } });
  const A = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  let res = await logout(A, 'cross-site');
  check('выход со ссылки чужого сайта: на доску, сессия не завершена', res.status === 303 && res.headers.get('location') === '/leads' && !(res.headers.get('set-cookie') ?? '').includes('session=') && (await page('/leads', A)).status === 200, `${res.status} ${res.headers.get('location')}`);
  res = await logout(A, 'same-site');
  check('…с соседнего поддомена (same-site) — тоже нет', res.status === 303 && res.headers.get('location') === '/leads' && (await page('/leads', A)).status === 200);
  res = await logout(A, 'same-origin');
  check('выход с самого сайта (same-origin) — сессия завершена', res.status === 303 && res.headers.get('location') === '/login' && (await page('/leads', A)).status === 307);
  res = await logout(A, 'cross-site');
  check('недействительная cookie по внешней ссылке — чистится (нет круга /login ↔ /leads)', res.status === 303 && res.headers.get('location') === '/login', `${res.status} ${res.headers.get('location')}`);
  const B = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  res = await logout(B, null);
  check('без заголовка (старый браузер) и «none» — как раньше: выход', res.status === 303 && res.headers.get('location') === '/login' && (await page('/leads', B)).status === 307);

  // --- 3.5: запись удаляется только из своего чаттера.
  const C = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  let r = await action('createLead', [{ company: 'ООО «Журнал удалений»', phone: '+7 900 019-10-01' }], { cookie: C });
  const leadId = r.data?.lead?.id;
  r = await action('createOrder', [leadId, {
    status: 'NEW', loadingStops: [{ city: 'Москва', street: 'Складская 1', contact: null }], unloadingStops: [{ city: 'Тула', street: 'Заводская 2', contact: null }],
    loadingDate: '2026-12-10', unloadingDate: '2026-12-11', cargo: 'Палеты', weightTons: 1, volumeM3: null, vehicleType: 'Тент', clientRate: 1000, carrierRate: 900,
  }], { cookie: C, path: '/orders' });
  const order = r.data?.order;
  check('заявка для проверки создана', r.data?.ok === true && !!order?.id, JSON.stringify(r.data).slice(0, 200));
  const opath = `/orders/${order?.number}`;
  const orderNote = (await action('addComment', [leadId, 'Примечание заявки', [], order.id], { cookie: C, path: opath })).data?.item?.id;
  const leadNote = (await action('addComment', [leadId, 'Примечание лида', []], { cookie: C, path: '/leads/' + leadId })).data?.item?.id;
  const exists = async (id) => Number((await db.query('select count(*) from "Comment" where id=$1', [id])).rows[0].count) === 1;
  r = await action('deleteFeedItem', [leadId, 'note', orderNote, null], { cookie: C, path: '/leads/' + leadId });
  check('запись чаттера заявки из чаттера лида не удаляется', r.data?.ok === false && r.data.error === 'Запись не найдена' && (await exists(orderNote)), JSON.stringify(r.data));
  r = await action('deleteFeedItem', [leadId, 'note', leadNote, order.id], { cookie: C, path: opath });
  check('запись чаттера лида из чаттера заявки не удаляется', r.data?.ok === false && (await exists(leadNote)), JSON.stringify(r.data));
  r = await action('deleteFeedItem', [leadId, 'note', orderNote, order.id], { cookie: C, path: opath });
  const r2 = await action('deleteFeedItem', [leadId, 'note', leadNote, null], { cookie: C, path: '/leads/' + leadId });
  check('каждая — из своего чаттера удаляется', r.data?.ok === true && r2.data?.ok === true && !(await exists(orderNote)) && !(await exists(leadNote)));

  // --- 5.2: журнал удалений.
  r = await action('deleteOrder', [order.id], { cookie: C, path: opath });
  const r3 = await action('deleteLead', [leadId], { cookie: C });
  check('заявка и лид удалены', r.data?.ok === true && r3.data?.ok === true, JSON.stringify([r.data, r3.data]));
  const logFile = process.env.E2E_APP_LOG;
  if (logFile && fs.existsSync(logFile)) {
    await new Promise((res) => setTimeout(res, 300));
    const lines = fs.readFileSync(logFile, 'utf8').split('\n').filter((l) => l.includes('AUDIT: '));
    const has = (what, id) => lines.some((l) => l.includes(`| ${what} | calls-a@detroid.ru (MANAGER) |`) && l.includes(`"${id}"`));
    check('AUDIT: удалённые примечания (заявки и лида) — кто и что', has('удалено примечание', orderNote) && has('удалено примечание', leadNote), lines.slice(-5).join('\n'));
    check('AUDIT: удалена заявка (номер) и удалён лид (название)', has('удалена заявка', order.id) && lines.some((l) => l.includes('| удалена заявка |') && l.includes(`number=${order.number}`))
      && has('удалён лид', leadId) && lines.some((l) => l.includes('| удалён лид |') && l.includes('ООО «Журнал удалений»')));
    check('AUDIT: время в строке (UTC, ISO)', lines.every((l) => /AUDIT: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z \| /.test(l)));
  } else {
    console.log('  (журнал удалений не проверен: нет E2E_APP_LOG — лога приложения)');
  }
  const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const auditCalls = {
    'src/actions/leads.ts': ['удалён лид', 'удалено примечание', 'удалена запись истории'],
    'src/actions/orders.ts': ['удалена заявка'],
    'src/actions/users.ts': ['удалён сотрудник'],
    'src/actions/carriers.ts': ['удалён перевозчик'],
    'src/actions/cities.ts': ['удалён город', 'город объединён и удалён', 'удалено написание города'],
    'src/actions/stages.ts': ['удалён этап'],
    'src/actions/tags.ts': ['удалён тег'],
    'src/actions/refusal.ts': ['удалена причина отказа'],
  };
  const missing = Object.entries(auditCalls).flatMap(([f, acts]) => acts.filter((a) => !src(f).includes(`audit("${a}"`)).map((a) => `${f}: ${a}`));
  check('все удаления пишут журнал (лиды, заявки, сотрудники, перевозчики, города, этапы, теги, причины)', missing.length === 0, missing.join('; '));

  // --- 6.3: копия файлов чаттера в deploy.sh, chown только нужных файлов.
  const deploy = src('scripts/deploy.sh');
  check('deploy.sh: копия файлов чаттера (uploads) перед обновлением, 5 последних', deploy.includes('backups/uploads-') && deploy.includes('tar -C /app/uploads') && /uploads-\*\.tar\.gz.*tail -n \+6/.test(deploy));
  const entry = src('docker-entrypoint.sh');
  check('docker-entrypoint.sh: chown только файлов не пользователя node', entry.includes('find /app/uploads') && entry.includes('! -user node') && !/chown -R node:node \/app\/uploads/.test(entry));
}
