// Автотест, часть 06: Безопасность (лимиты входа, сессии, доступ).
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { BASE, action, check, db, login, page, randomIp } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

// Общие для блоков этой части переменные ответа и страницы.
let p, r;

// ===========================================================================
console.log('\n▶ Безопасность');
let hres = await fetch(BASE + '/login');
check('X-Frame-Options: DENY', hres.headers.get('x-frame-options') === 'DENY', hres.headers.get('x-frame-options'));
check('X-Content-Type-Options: nosniff', hres.headers.get('x-content-type-options') === 'nosniff');
check('Referrer-Policy: same-origin', hres.headers.get('referrer-policy') === 'same-origin');
check('Permissions-Policy запрещает камеру/микрофон', (hres.headers.get('permissions-policy') ?? '').includes('camera=()'));
check('нет заголовка X-Powered-By', !hres.headers.get('x-powered-by'));

// Ограничение неудачных попыток входа
const ipA = randomIp();
const MSG_BAD = 'Неверный email или пароль';
let lim;
for (let i = 1; i <= 5; i++) lim = await login('admin@detroid.ru', 'wrong-' + i, ipA);
check('5 неверных паролей — обычная ошибка', lim.data?.error === MSG_BAD, JSON.stringify(lim.data));
lim = await login('admin@detroid.ru', 'NewAdminPass1', ipA);
check('6-я попытка (даже с верным паролем) — блокировка', !lim.cookie && /Слишком много неудачных попыток/.test(lim.data?.error ?? ''), JSON.stringify(lim.data));
lim = await login('petr@detroid.ru', 'PetrNewPass1', ipA);
check('с того же IP другой пользователь входит', !!lim.cookie, JSON.stringify(lim.data));
lim = await login('admin@detroid.ru', 'NewAdminPass1');
check('с другого IP заблокированный email входит', !!lim.cookie, JSON.stringify(lim.data));
lim = await login('nobody-' + Date.now() + '@detroid.ru', 'whatever1', ipA);
check('несуществующий email — та же ошибка', lim.data?.error === MSG_BAD, JSON.stringify(lim.data));

const ipB = randomIp();
for (let i = 1; i <= 20; i++) await login(`ghost${i}-${Date.now()}@detroid.ru`, 'wrong-pass', ipB);
lim = await login('petr@detroid.ru', 'PetrNewPass1', ipB);
check('20 неудач с одного IP — IP заблокирован', !lim.cookie && /Слишком много/.test(lim.data?.error ?? ''), JSON.stringify(lim.data));

// Выход отзывает сессию
const devA = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
const devB = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
check('два входа — две cookie', !!devA && !!devB && devA !== devB);
r = await action('logout', [], { cookie: devA });
check('logout → редирект на /login', (r.redirect ?? '').includes('/login'), `${r.status} ${r.redirect}`);
p = await page('/leads', devA);
check('после выхода скопированная cookie не работает', p.status === 307 && (p.location ?? '').includes('/api/auth/logout'), `${p.status} ${p.location}`);
p = await page('/leads', devB);
check('на втором устройстве сессия жива', p.status === 200, p.status);
check('отозванная сессия записана в БД', Number((await db.query('select count(*) from "RevokedSession"')).rows[0].count) >= 1);

// Ограничения длины полей лида
const anyLead = (await db.query('select id from "Lead" order by "createdAt" limit 1')).rows[0].id;
r = await action('updateLead', [{ id: anyLead, company: 'Я'.repeat(201) }], { cookie: ADMIN });
check('компания длиннее 200 — ошибка', r.data?.ok === false && /не длиннее 200/.test(r.data.error), JSON.stringify(r.data));
r = await action('updateLead', [{ id: anyLead, phone: '1'.repeat(51) }], { cookie: ADMIN });
check('телефон длиннее 50 — ошибка', r.data?.ok === false && /не длиннее 50/.test(r.data.error), JSON.stringify(r.data));
r = await action('updateLead', [{ id: anyLead, contactName: 'Б'.repeat(121) }], { cookie: ADMIN });
check('контакт длиннее 120 — ошибка', r.data?.ok === false && /не длиннее 120/.test(r.data.error), JSON.stringify(r.data));

// Доска не загружает тексты примечаний
const marker = 'секретная-заметка-' + Date.now();
r = await action('addComment', [anyLead, marker, []], { cookie: ADMIN, path: '/leads/' + anyLead });
check('примечание добавлено', r.data?.ok === true, JSON.stringify(r.data));
p = await page('/leads', ADMIN);
check('на доске нет текстов примечаний', p.status === 200 && !p.html.includes(marker), p.status);
p = await page('/leads/' + anyLead, ADMIN);
check('на странице лида примечание есть', p.status === 200 && p.html.includes(marker), p.status);
