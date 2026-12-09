// Автотест, часть 16: 0.19.5: CSP, лимит входа на email, bcrypt 12.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { BASE, check, db, login } from '../lib.mjs';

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
