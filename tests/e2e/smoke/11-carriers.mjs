// Автотест, часть 11: 0.17.2–0.17.3: «Перевозчики» и «Направления».
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import path from 'node:path';
import { APP, action, check, db, kopText, login, page, userId } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

console.log('\n▶ 0.17.2: «Перевозчики»');
{
  const { execFileSync } = await import('node:child_process');
  const APP_ROOT = path.resolve(APP, '../../..');
  const prepare = () => execFileSync('npx', ['tsx', 'prisma/prepare-db.ts'], { cwd: APP_ROOT, env: { ...process.env }, encoding: 'utf8', timeout: 180_000 });
  const carriers = async () => (await db.query('select id, name, "nameKey", inn, contact, email from "Carrier" order by name')).rows;
  const byInn = async (inn) => (await db.query('select * from "Carrier" where inn=$1', [inn])).rows;
  const byKey = async (key) => (await db.query('select * from "Carrier" where "nameKey"=$1', [key])).rows;

  // Первичное заполнение (prepare-db, шаг 8): таблицы нет → создаётся и заполняется из заявок.
  await db.query('drop table "Carrier"');
  const log1 = prepare();
  const list = await carriers();
  const m = log1.match(/справочник перевозчиков создан; добавлено из заявок — (\d+)/);
  check('prepare-db: справочник создан и заполнен из заявок', !!m && Number(m[1]) === list.length && list.length > 0, log1.trim());
  const inns = (await db.query(`select distinct regexp_replace("carrierInn", '\\s', '', 'g') inn from "Order" where "carrierInn" ~ '^\\s*(\\d{10}|\\d{12})\\s*$' and coalesce(btrim("carrierName"), '') <> ''`)).rows.map((x) => x.inn);
  check(`каждый ИНН из заявок — ровно одна запись (${inns.length})`, inns.length > 0 && inns.every((i) => list.filter((c) => c.inn === i).length === 1));
  const magLast = (await db.query(`select "carrierName" n from "Order" where "carrierInn"='7701234567' and coalesce(btrim("carrierName"), '') <> '' order by "createdAt" desc limit 1`)).rows[0];
  const mag = list.find((c) => c.inn === '7701234567');
  check('название — из самой свежей заявки с этим ИНН', !!mag && mag.name === magLast.n.replace(/\s+/g, ' ').trim(), JSON.stringify(mag));
  const keys = list.map((c) => (c.inn ?? '') + '|' + c.nameKey);
  check('без повторов (ИНН + название)', new Set(keys).size === keys.length);
  check('заявки без ИНН — по названию (ИП Петров А. А. из сида)', list.some((c) => c.nameKey === 'ип петров а. а.' && !c.inn));
  const log2 = prepare();
  check('повторный запуск prepare-db — справочник не трогает', /изменений не требуется/.test(log2) && (await carriers()).length === list.length, log2.trim());
  await db.query('delete from "Carrier" where id=$1', [mag.id]);
  prepare();
  check('удалённый перевозчик после перезапуска не возвращается', (await byInn('7701234567')).length === 0);

  // Раздел, меню, поиск в шапке.
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  let p = await page('/carriers?view=list', A.cookie);
  check('/carriers?view=list у менеджера — общий справочник', p.status === 200 && p.html.includes('data-carriers') && list.every((c) => p.html.includes(`data-carrier-row="${c.id}"`) || c.id === mag.id));
  check('колонки: перевозчик, ИНН, контакт, e-mail, заявок, последняя заявка',
    ['Перевозчик</th>', 'ИНН</th>', 'Контакт</th>', 'E-mail</th>', 'Заявок</th>', 'Последняя заявка</th>'].every((t) => p.html.includes(t)));
  check('пункт меню «Перевозчики»', p.html.includes('href="/carriers"') && p.html.includes('Перевозчики'));
  check('поиск в шапке ищет перевозчиков', p.html.includes('Поиск: перевозчик, ИНН, город…'));
  check('/carriers без входа — на вход', [302, 303, 307].includes((await page('/carriers')).status));
  const petrov = list.find((c) => c.nameKey === 'ип петров а. а.');
  const petrovOrders = (await db.query(`select count(*)::int n, max("createdAt") t from "Order" where coalesce("carrierInn", '') = '' and lower(btrim("carrierName"))=lower('ИП Петров А. А.')`)).rows[0];
  const prow = (() => { const i = p.html.indexOf(`data-carrier-row="${petrov.id}"`); return p.html.slice(i, p.html.indexOf('</tr>', i)); })();
  check(`«Заявок» и «Последняя заявка» — по всем заявкам (${petrovOrders.n})`,
    prow.includes(`data-c-count="">${petrovOrders.n}<`) || new RegExp(`data-c-count[^>]*>${petrovOrders.n}<`).test(prow), prow.slice(0, 400));
  check('дата последней заявки (время CRM)', prow.includes(new Date(petrovOrders.t).toLocaleDateString('ru-RU', { timeZone: 'Asia/Yekaterinburg', day: '2-digit', month: '2-digit', year: 'numeric' })));

  // Действия справочника: любой добавляет, правит, удаляет (В1); проверки полей.
  let r = await action('createCarrier', [{ name: '  ООО  «Северный путь» ', inn: '7712 345 678', contact: 'Ирина, +7 900 000-00-01', email: 'Sever@Mail.RU' }], { cookie: A.cookie, path: '/carriers' });
  check('добавить перевозчика (менеджер)', r.data?.ok === true, JSON.stringify(r.data));
  const sever = (await byInn('7712345678'))[0];
  check('название без лишних пробелов, ИНН без пробелов, e-mail в нижнем регистре', sever?.name === 'ООО «Северный путь»' && sever?.email === 'sever@mail.ru' && sever?.nameKey === 'ооо северный путь', JSON.stringify(sever));
  r = await action('createCarrier', [{ name: 'Другое имя', inn: '7712345678', contact: '', email: '' }], { cookie: B.cookie, path: '/carriers' });
  check('тот же ИНН — ошибка', r.data?.error === 'Перевозчик с ИНН 7712345678 уже есть в справочнике — «ООО «Северный путь»»', JSON.stringify(r.data));
  r = await action('createCarrier', [{ name: 'Без ИНН Тест', inn: '', contact: '', email: '' }], { cookie: B.cookie, path: '/carriers' });
  const r2 = await action('createCarrier', [{ name: 'без инн  тест', inn: '', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' });
  check('без ИНН то же название — ошибка', r.data?.ok === true && r2.data?.error === 'Перевозчик «Без ИНН Тест» без ИНН уже есть в справочнике', JSON.stringify(r2.data));
  check('пустое название — ошибка', (await action('createCarrier', [{ name: '  ', inn: '', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' })).data?.error === 'Укажите название перевозчика');
  check('неверный ИНН — ошибка', (await action('createCarrier', [{ name: 'Х', inn: '123', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' })).data?.error === 'ИНН перевозчика — 10 или 12 цифр');
  check('неверный e-mail — ошибка', (await action('createCarrier', [{ name: 'Х', inn: '', contact: '', email: 'нет' }], { cookie: A.cookie, path: '/carriers' })).data?.error === 'Некорректный e-mail перевозчика');
  r = await action('createCarrier', [{ name: 'Аноним Без Входа', inn: '', contact: '', email: '' }], { path: '/carriers' });
  check('без входа — отказ', r.data?.ok !== true && (await byKey('аноним без входа')).length === 0, `${r.status} ${JSON.stringify(r.data)}`);
  r = await action('updateCarrier', [sever.id, { name: 'ООО «Северный путь+»', inn: '7712345678', contact: 'Ирина', email: '' }], { cookie: B.cookie, path: '/carriers' });
  const sever2 = (await byInn('7712345678'))[0];
  check('изменить чужого перевозчика (другой менеджер)', r.data?.ok === true && sever2.name === 'ООО «Северный путь+»' && sever2.contact === 'Ирина' && sever2.email === null, JSON.stringify(r.data));
  const noInn = (await byKey('без инн тест'))[0];
  r = await action('updateCarrier', [noInn.id, { name: 'Без ИНН Тест', inn: '7712345678', contact: '', email: '' }], { cookie: A.cookie, path: '/carriers' });
  check('изменить: ИНН другого перевозчика — ошибка', r.data?.error?.startsWith('Перевозчик с ИНН 7712345678 уже есть'), JSON.stringify(r.data));
  r = await action('deleteCarrier', [noInn.id], { cookie: B.cookie, path: '/carriers' });
  check('удалить (любой)', r.data?.ok === true && (await byKey('без инн тест')).length === 0);
  check('удалить ещё раз — «не найден»', (await action('deleteCarrier', [noInn.id], { cookie: A.cookie, path: '/carriers' })).data?.error === 'Перевозчик не найден — возможно, его уже удалили');
  r = await action('listCarrierOptions', [], { cookie: A.cookie, path: '/orders' });
  check('подсказки формы заявки: весь справочник', r.data?.ok === true && r.data.carriers.length === (await carriers()).length && r.data.carriers.some((c) => c.inn === '7712345678' && c.contact === 'Ирина'), JSON.stringify(r.data).slice(0, 200));
  r = await action('listCarrierOptions', [], { path: '/orders' });
  check('подсказки без входа — отказ', r.data?.ok !== true && !r.raw.includes('7712345678'), `${r.status} ${JSON.stringify(r.data)}`);

  // Автодобавление (Б1) при сохранении заявки; заявка хранит свою копию.
  const aId = await userId('calls-a@detroid.ru');
  const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0].id;
  const base = { status: 'NEW', loadingStops: [{ city: 'Москва' }], unloadingStops: [{ city: 'Тула' }], clientRate: null, carrierRate: null };
  const before = (await carriers()).length;
  let o = await action('createOrder', [leadA, { ...base, carrierName: 'ООО «Новый Ветер»', carrierInn: '500100732259', carrierContact: 'Глеб', carrierEmail: 'veter@ya.ru' }], { cookie: A.cookie, path: '/orders' });
  const veter = (await byInn('500100732259'))[0];
  check('новая заявка с новым перевозчиком — он в справочнике', o.data?.ok === true && veter?.name === 'ООО «Новый Ветер»' && veter.contact === 'Глеб' && veter.email === 'veter@ya.ru', JSON.stringify(o.data).slice(0, 200));
  o = await action('createOrder', [leadA, { ...base, carrierName: 'Ветер (другое написание)', carrierInn: '500100732259', carrierContact: 'Кто-то', carrierEmail: null }], { cookie: A.cookie, path: '/orders' });
  const veter2 = await byInn('500100732259');
  check('тот же ИНН — новой записи нет, справочник не перезаписан', o.data?.ok === true && veter2.length === 1 && veter2[0].name === 'ООО «Новый Ветер»' && veter2[0].contact === 'Глеб');
  const ord = o.data.order;
  check('…а в заявке — её данные', ord.carrierName === 'Ветер (другое написание)' && ord.carrierContact === 'Кто-то');
  o = await action('createOrder', [leadA, { ...base, carrierName: null }], { cookie: A.cookie, path: '/orders' });
  check('заявка без перевозчика — справочник не меняется', o.data?.ok === true && (await carriers()).length === before + 1);
  const blank = o.data.order;
  // Страница заявки сохраняет поля по одному — без дублей.
  await action('updateOrder', [blank.id, { carrierName: 'ИП  Поля Пошагово' }], { cookie: A.cookie, path: '/orders' });
  let step = await byKey('ип поля пошагово');
  check('страница заявки: название — запись без ИНН', step.length === 1 && step[0].inn === null && step[0].name === 'ИП Поля Пошагово', JSON.stringify(step));
  await action('updateOrder', [blank.id, { carrierInn: '7707083893' }], { cookie: A.cookie, path: '/orders' });
  await action('updateOrder', [blank.id, { carrierContact: 'Поля, +7 900 1' }], { cookie: A.cookie, path: '/orders' });
  step = await byKey('ип поля пошагово');
  check('…затем ИНН и контакт — дописаны в ту же запись (без дубля)', step.length === 1 && step[0].inn === '7707083893' && step[0].contact === 'Поля, +7 900 1', JSON.stringify(step));
  await action('updateOrder', [blank.id, { carrierContact: 'Другой контакт' }], { cookie: A.cookie, path: '/orders' });
  check('…заполненное поле справочника не перезаписывается', (await byKey('ип поля пошагово'))[0].contact === 'Поля, +7 900 1');
  // Выбор из подсказок — четыре поля одним сохранением.
  o = await action('updateOrder', [blank.id, { carrierName: sever2.name, carrierInn: sever2.inn, carrierContact: sever2.contact, carrierEmail: null }], { cookie: A.cookie, path: '/orders' });
  check('выбор из справочника — 4 поля одним сохранением', o.data?.ok === true && o.data.order.carrierName === 'ООО «Северный путь+»' && o.data.order.carrierInn === '7712345678' && o.data.order.carrierContact === 'Ирина' && (await byInn('7712345678')).length === 1);
  // Правка и удаление в справочнике заявку не меняют.
  await action('updateCarrier', [sever2.id, { name: 'ООО «Переименован»', inn: '7712345678', contact: 'Новый', email: 'x@y.ru' }], { cookie: B.cookie, path: '/carriers' });
  await action('deleteCarrier', [sever2.id], { cookie: B.cookie, path: '/carriers' });
  const kept = (await db.query('select "carrierName", "carrierInn", "carrierContact" from "Order" where id=$1', [blank.id])).rows[0];
  check('правка и удаление перевозчика заявку не меняют', kept.carrierName === 'ООО «Северный путь+»' && kept.carrierInn === '7712345678' && kept.carrierContact === 'Ирина', JSON.stringify(kept));
  o = await action('copyOrder', [blank.id], { cookie: A.cookie, path: '/orders' });
  check('копия заявки с удалённым перевозчиком — он снова в справочнике', o.data?.ok === true && (await byInn('7712345678'))[0]?.name === 'ООО «Северный путь+»');
  p = await page('/carriers?view=list', B.cookie);
  const vrow = (() => { const i = p.html.indexOf(`data-carrier-row="${veter.id}"`); return p.html.slice(i, p.html.indexOf('</tr>', i)); })();
  check('«Заявок» у нового перевозчика — 2 (по ИНН, разные названия)', new RegExp(`data-c-count[^>]*>2<`).test(vrow), vrow.slice(0, 300));
  p = await page(`/orders/${ord.number}`, A.cookie);
  check('страница заявки: поля перевозчика на месте', p.status === 200 && p.html.includes('data-field="carrierName"') && p.html.includes('data-field="carrierInn"') && p.html.includes('value="Ветер (другое написание)"'));
}

console.log('\n▶ 0.17.3: «Перевозчики → Направления», карточка перевозчика');
{
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  const aId = await userId('calls-a@detroid.ru');
  const bId = await userId('calls-b@detroid.ru');
  const leadA = (await db.query('select id, company from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
  const leadB = (await db.query('select id, company from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [bId])).rows[0];
  const mk = async (cookie, leadId, extra) => {
    const r = await action('createOrder', [leadId, { status: 'NEW', vehicleType: 'Тент', weightTons: 20, ...extra }], { cookie, path: '/orders' });
    if (!r.data?.ok) console.log('    createOrder:', JSON.stringify(r.data));
    return r.data?.order;
  };
  const N1 = { carrierName: 'ООО «Направление-1»', carrierInn: '7736207543' };
  const o1 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-01', clientRate: 123456, carrierRate: 85000, carrierVat: 'VAT22', loadingStops: [{ city: 'г. Смоукград' }], unloadingStops: [{ city: 'Тестополь' }] });
  const o2 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-10', carrierRate: 70000, carrierVat: 'NONE', loadingStops: [{ city: 'смоукград' }], unloadingStops: [{ city: 'ТЕСТОПОЛЬ' }] });
  const o3 = await mk(B.cookie, leadB.id, { carrierName: 'ИП Направленцев', createdAt: '2026-11-20', carrierRate: 95000, carrierVat: 'VAT22',
    loadingStops: [{ city: 'Смоукград' }, { city: 'Промежуточный' }], unloadingStops: [{ city: 'Серединка' }, { city: 'Тестополь' }] });
  const o4 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-15', carrierRate: null, loadingStops: [{ city: 'Смоукград' }], unloadingStops: [{ city: 'Тестополь' }] });
  const o5 = await mk(A.cookie, leadA.id, { ...N1, createdAt: '2026-11-25', carrierRate: 60000, carrierVat: 'VAT22', weightTons: 1.5, loadingStops: [{ city: 'Тестополь' }], unloadingStops: [{ city: 'Смоукград' }] });
  check('заявки для направлений созданы', [o1, o2, o3, o4, o5].every(Boolean));
  const rowOf = (html, attr, id) => { const i = html.indexOf(`${attr}="${id}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</tr>', i)); };
  const num = (row, attr) => (row.match(new RegExp(`${attr}(?:="[^"]*")?[^>]*>(\\d+)<`)) || [])[1];
  const K = (rub) => kopText(Math.round(rub * 100));
  // Города не из справочника — группа по названию (0.18.0: префикс «name:»).
  const DIR = 'name:смоукград→name:тестополь';
  const BACK = 'name:тестополь→name:смоукград';

  // Вкладка «Направления».
  let p = await page('/carriers?view=directions', A.cookie);
  check('/carriers?view=directions у менеджера', p.status === 200 && p.html.includes('data-directions'), p.status);
  check('вкладки «Направления | Перевозчики», активна «Направления»', /data-carriers-tab="directions"[^>]*aria-current="page"|aria-current="page"[^>]*data-carriers-tab="directions"/.test(p.html) && p.html.includes('href="/carriers?view=list"'));
  let row = rowOf(p.html, 'data-direction', DIR);
  check('направление: «г. Смоукград», «смоукград», «ТЕСТОПОЛЬ» — одно; через промежуточные — тоже', num(row, 'data-d-trips') === '3', row.slice(0, 300));
  check('перевозчиков на направлении — 2 (ИНН и без ИНН)', num(row, 'data-d-carriers') === '2');
  check('без заявки без ставки и обратного направления', !!rowOf(p.html, 'data-direction', BACK) && num(rowOf(p.html, 'data-direction', BACK), 'data-d-trips') === '1');
  check('название города без «г.» — как в самом свежем рейсе', row.includes('>Смоукград<') && !p.html.includes('г. Смоукград'));
  check('последняя ставка — самого свежего рейса (95 000, НДС 22%, без НДС 77 868,85)', row.includes(K(95000)) && row.includes('НДС 22%') && row.includes(K(77868.85)));
  check('мин – макс: с налогом и без НДС отдельно', row.includes(`${K(70000)} – ${K(95000)}`) && row.includes(`${K(69672.13)} – ${K(77868.85)}`), row.slice(0, 600));
  check('последний рейс — дата и перевозчик', row.includes('20.11.2026') && row.includes('ИП Направленцев'));
  check('клиента и ставки клиента на странице нет', !p.html.includes(leadA.company) && !p.html.includes(leadB.company) && !p.html.includes('123456') && !p.html.includes(K(123456)));
  check('направления видит и Admin', (await page('/carriers?view=directions', ADMIN)).html.includes(`data-direction="${DIR}"`));
  {
    const d0 = (await page('/carriers', A.cookie)).html;
    const order = [...d0.matchAll(/data-carriers-tab="(\w+)"/g)].map((m) => m[1]).join(',');
    check('0.19.4: вкладки по порядку «Направления» → «Перевозчики»', order === 'directions,list', order);
    check('0.19.4: /carriers открывает «Направления»', d0.includes(`data-direction="${DIR}"`)
      && /data-carriers-tab="directions"[^>]*aria-current="page"|aria-current="page"[^>]*data-carriers-tab="directions"/.test(d0)
      && /data-carriers-tab="directions"[^>]*href="\/carriers"/.test(d0) && /data-carriers-tab="list"[^>]*href="\/carriers\?view=list"/.test(d0));
    check('0.19.4: старый адрес ?view=directions — тоже «Направления»', (await page('/carriers?view=directions', A.cookie)).html.includes(`data-direction="${DIR}"`));
    const l0 = (await page('/carriers?view=list', A.cookie)).html;
    check('0.19.4: ?view=list — вкладка «Перевозчики» со списком', l0.includes('data-carrier-row=') && /data-carriers-tab="list"[^>]*aria-current="page"|aria-current="page"[^>]*data-carriers-tab="list"/.test(l0));
  }

  // Карточка перевозчика.
  const c1 = (await db.query(`select id from "Carrier" where inn='7736207543'`)).rows[0];
  const c3 = (await db.query(`select id from "Carrier" where "nameKey"='ип направленцев'`)).rows[0];
  p = await page('/carriers?view=list', B.cookie);
  check('название в списке — ссылка на карточку', p.html.includes(`href="/carriers/${c1.id}"`));
  p = await page(`/carriers/${c1.id}`, B.cookie);
  check('карточка перевозчика (другой менеджер)', p.status === 200 && p.html.includes(`data-carrier-card="${c1.id}"`) && p.html.includes('ООО «Направление-1»'), p.status);
  check('0.19.4: «← Перевозчики» в карточке ведёт на список', p.html.includes('href="/carriers?view=list"'));
  check('реквизиты: ИНН, «Заявок» — все заявки с ним (4)', p.html.includes('7736207543') && /data-req="count"[^]*?>4</.test(p.html));
  check('направления перевозчика: туда 2, обратно 1', num(rowOf(p.html, 'data-direction', DIR), 'data-d-trips') === '2' && num(rowOf(p.html, 'data-direction', BACK), 'data-d-trips') === '1');
  check('рейсы — только со ставкой (3), свежие сверху', [o5, o2, o1].every((o) => p.html.includes(`data-trip="${o.number}"`)) && !p.html.includes(`data-trip="${o4.number}"`)
    && p.html.indexOf(`data-trip="${o5.number}"`) < p.html.indexOf(`data-trip="${o2.number}"`) && p.html.indexOf(`data-trip="${o2.number}"`) < p.html.indexOf(`data-trip="${o1.number}"`));
  const t1 = rowOf(p.html, 'data-trip', o1.number);
  check('рейс: дата, кузов, вес, ставка с налогом и без НДС', t1.includes('01.11.2026') && t1.includes('Тент') && t1.includes('20 т') && t1.includes(K(85000)) && t1.includes('НДС 22%') && t1.includes(K(69672.13)), t1.slice(0, 500));
  check('вес с запятой (1,5 т); «Без НДС» — без вычета', rowOf(p.html, 'data-trip', o5.number).includes('1,5 т') && rowOf(p.html, 'data-trip', o2.number).includes('Без НДС') && rowOf(p.html, 'data-trip', o2.number).includes(`без НДС <!-- -->${K(70000)}`));
  check('чужая заявка — номер без ссылки', t1.includes(`№<!-- -->${o1.number}`) && !t1.includes(`href="/orders/${o1.number}"`), t1.slice(-300));
  check('клиента в карточке нет', !p.html.includes(leadA.company));
  p = await page(`/carriers/${c1.id}`, A.cookie);
  check('своя заявка — ссылка на неё', rowOf(p.html, 'data-trip', o1.number).includes(`href="/orders/${o1.number}"`));
  check('Admin — ссылки на все заявки', rowOf((await page(`/carriers/${c3.id}`, ADMIN)).html, 'data-trip', o3.number).includes(`href="/orders/${o3.number}"`));
  p = await page(`/carriers/${c3.id}`, A.cookie);
  check('промежуточные города — «через …»', rowOf(p.html, 'data-trip', o3.number).includes('через <!-- -->Промежуточный, Серединка'), rowOf(p.html, 'data-trip', o3.number).slice(0, 600));
  check('поиск в шапке на карточке — по рейсам', p.html.includes('Поиск рейсов: город, кузов, №…'));
  check('несуществующий перевозчик — 404', (await page('/carriers/nope-404', A.cookie)).status === 404);
  check('карточка без входа — на вход', [302, 303, 307].includes((await page(`/carriers/${c1.id}`)).status));
  p = await page(`/carriers/${(await db.query(`select id from "Carrier" where inn is null order by "createdAt" limit 1`)).rows[0].id}`, A.cookie);
  check('перевозчик без рейсов — пустая карточка с подсказкой', p.status === 200);

  // Удалили из справочника — рейсы остаются в «Направлениях» (без ссылки на карточку).
  await action('deleteCarrier', [c3.id], { cookie: A.cookie, path: '/carriers' });
  p = await page('/carriers?view=directions', A.cookie);
  check('удалённый перевозчик: рейсы в направлениях остаются', num(rowOf(p.html, 'data-direction', DIR), 'data-d-trips') === '3' && (await page(`/carriers/${c3.id}`, A.cookie)).status === 404);
}
