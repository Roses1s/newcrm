// Автотест, часть 02: Заявки и клиенты.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { BASE, ROOT, UPLOADS, action, check, db, kopText, login, marginByMonthFromDb, crmMonth, page, tileOf } from '../lib.mjs';
import { ADMIN, m1, m2 } from './01-auth-users.mjs';

console.log('\n▶ Заявки и клиенты');
{
  const MGR1o = (await login('manager1@detroid.ru', 'manager123')).cookie;
  const MGR2o = (await login('manager2@detroid.ru', 'manager123')).cookie;
  // Лид manager1 без заявок и клиент manager2 (есть заявка в сиде).
  const greb = (await db.query(
    `select id, company, "assignedManagerId" from "Lead" l where "assignedManagerId"=$1
     and not exists (select 1 from "Order" o where o."leadId"=l.id) order by company limit 1`, [m1])).rows[0];
  const stroy = (await db.query(
    `select id, company from "Lead" where company='ООО «СтройГрупп»' and "assignedManagerId"=$1`, [m2])).rows[0];
  check('тестовые лиды найдены', !!greb && !!stroy, JSON.stringify({ greb, stroy }));
  const GREB = greb.company;

  // «Клиенты» — вся база CRM: и лиды без заявок, и чужие клиенты (без деталей).
  {
    const leadsOf = async (id) => (await db.query(
      'select id, company, phone, "contactName" from "Lead" where "assignedManagerId"=$1', [id])).rows;
    const own = await leadsOf(m1);
    const foreign = await leadsOf(m2);
    const pc = await page('/clients', MGR1o);
    check('«Клиенты»: лид без заявок тоже в списке', pc.status === 200 && pc.html.includes(GREB), pc.status);
    check('«Клиенты»: видны все клиенты CRM, включая чужих',
      [...own, ...foreign].every((l) => pc.html.includes(l.company)));
    check('«Клиенты»: свои контакты видны', own.every((l) => pc.html.includes(l.phone)));
    const noPhone = foreign.filter((l) => !pc.html.includes(l.phone));
    check('«Клиенты»: телефоны чужих клиентов видны (0.16.3)', noPhone.length === 0,
      noPhone.map((l) => l.company).join(', '));
    const fWithContact = foreign.filter((l) => l.contactName);
    check('«Клиенты»: контактное лицо чужого клиента видно (0.16.2)', fWithContact.length > 0 && fWithContact.every((l) => pc.html.includes(l.contactName)),
      fWithContact.length);
    const pf = await page('/leads/' + foreign[0].id, MGR1o);
    check('чужую карточку клиента открыть нельзя',
      pf.html.includes('Нет доступа к карточке клиента') && !pf.html.includes(foreign[0].phone) && !pf.html.includes('Заявки клиента'),
      pf.status);
    const pa = await page('/leads/' + foreign[0].id, ADMIN);
    check('админ открывает любую карточку', pa.status === 200 && pa.html.includes('Заявки клиента') && pa.html.includes(foreign[0].phone));
    const p404 = await page('/leads/nope-not-exists', MGR1o);
    check('несуществующий клиент — 404', p404.status === 404, p404.status);
  }

  let p1 = await page('/orders', MGR1o);
  check('/orders у менеджера — только свои заявки',
    p1.status === 200 && p1.html.includes('ТрансЛогистик') && !p1.html.includes('СтройГрупп'), p1.status);
  p1 = await page('/orders', ADMIN);
  check('/orders у админа — все заявки', p1.html.includes('ТрансЛогистик') && p1.html.includes('СтройГрупп'));
  p1 = await page('/orders?manager=' + m2, ADMIN);
  check('/orders: фильтр админа по менеджеру', p1.html.includes('СтройГрупп') && !p1.html.includes('ТрансЛогистик'));

  const input = {
    status: 'NEW',
    loadingStops: [{ city: 'Москва', street: 'Складская 1', contact: null }],
    unloadingStops: [{ city: 'Тула', street: 'Заводская 2', contact: 'Пётр, +7 900 555-66-77' }],
    loadingDate: '2026-12-10', unloadingDate: '2026-12-11', cargo: 'Палеты', weightTons: 10,
    volumeM3: null, vehicleType: 'Тент', clientRate: 80000, carrierRate: 65000,
    carrierName: 'ИП Петров', driverName: 'Сергей', driverPhone: '+7 900 111-22-33',
    vehiclePlate: 'А001АА 77', comment: 'Тест',
  };
  let o = await action('createOrder', [greb.id, { ...input, loadingStops: [{ city: '  ', street: 'Складская 1' }] }], { cookie: MGR1o, path: '/orders' });
  check('без города загрузки — ошибка (0.15.0)', o.data?.error === 'Укажите город загрузки', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, unloadingStops: [] }], { cookie: MGR1o, path: '/orders' });
  check('без точки выгрузки — ошибка (0.15.0)', o.data?.error === 'Укажите город выгрузки', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, loadingStops: Array.from({ length: 11 }, () => ({ city: 'Москва' })) }], { cookie: MGR1o, path: '/orders' });
  check('больше 10 точек — ошибка (0.15.0)', o.data?.error === 'Не больше 10 точек', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, loadingStops: [{ city: 'Москва', hack: 1 }] }], { cookie: MGR1o, path: '/orders' });
  check('неизвестное поле точки — ошибка (0.15.0)', o.data?.error === 'Некорректное поле точки маршрута', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, unloadingDate: '2026-12-01' }], { cookie: MGR1o, path: '/orders' });
  check('выгрузка раньше загрузки — ошибка', o.data?.error === 'Дата выгрузки не может быть раньше даты загрузки', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, loadingDate: '2026-02-30' }], { cookie: MGR1o, path: '/orders' });
  check('несуществующая дата — ошибка', o.data?.ok === false && String(o.data.error).includes('дата'), JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, weightTons: -5 }], { cookie: MGR1o, path: '/orders' });
  check('отрицательный вес — ошибка', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, { ...input, status: 'HACK' }], { cookie: MGR1o, path: '/orders' });
  check('неизвестный статус — ошибка', o.data?.error === 'Некорректный статус', JSON.stringify(o.data));
  o = await action('createOrder', [greb.id, input], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не создаёт заявку по лиду', o.data?.error === 'Нет доступа к этому лиду', JSON.stringify(o.data));

  o = await action('createOrder', [greb.id, input], { cookie: MGR1o, path: '/orders' });
  const created = o.data?.order;
  check('заявка из лида создана', o.data?.ok === true && created?.client.id === greb.id && created.manager.id === m1, JSON.stringify(o.data));
  check('номер — следующий по порядку (№5)', created?.number === 5, created?.number);
  check('дата сохраняется без сдвига', created?.loadingDate === '2026-12-10' && created?.unloadingDate === '2026-12-11',
    `${created?.loadingDate} ${created?.unloadingDate}`);
  check('автор заявки', created?.createdBy.id === m1);

  o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван' }], { cookie: MGR1o, path: '/orders' });
  check('редактирование заявки', o.data?.ok === true && o.data.order.clientRate === 90000 && o.data.order.driverName === 'Иван' && o.data.order.cargo === 'Палеты', JSON.stringify(o.data));
  // 0.14.5: правка — только переданные поля; статус так не меняется.
  await action('setOrderStatus', [created.id, 'VERIFIED'], { cookie: MGR1o, path: '/orders' });
  o = await action('updateOrder', [created.id, { cargo: 'Трубы' }], { cookie: MGR1o, path: '/orders' });
  check('правка одного поля не трогает статус и другие поля (0.14.5)', o.data?.ok === true && o.data.order.cargo === 'Трубы' && o.data.order.status === 'VERIFIED' && o.data.order.driverName === 'Иван' && o.data.order.clientRate === 90000, JSON.stringify(o.data?.order));
  o = await action('updateOrder', [created.id, { status: 'UNLOADED' }], { cookie: MGR1o, path: '/orders' });
  let stNow = (await db.query('select status::text s from "Order" where id=$1', [created.id])).rows[0].s;
  check('статус через правку полей — ошибка, статус прежний (0.14.5)', o.data?.ok === false && o.data.error === 'Некорректное поле заявки' && stNow === 'VERIFIED', `${JSON.stringify(o.data)} ${stNow}`);
  o = await action('updateOrder', [created.id, { unloadingDate: '2026-12-01' }], { cookie: MGR1o, path: '/orders' });
  check('правка даты сверяется с сохранённой (0.14.5)', o.data?.error === 'Дата выгрузки не может быть раньше даты загрузки', JSON.stringify(o.data));
  o = await action('updateOrder', [created.id, { loadingCity: 'Тверь' }], { cookie: MGR1o, path: '/orders' });
  check('старые поля города/адреса в правке — ошибка (0.15.0)', o.data?.error === 'Некорректное поле заявки', JSON.stringify(o.data));
  o = await action('updateOrder', [created.id, { cargo: 'Палеты' }], { cookie: MGR1o, path: '/orders' });
  // Деньги: DECIMAL(12,2), копейки округляются, маржа без ошибок float.
  o = await action('updateOrder', [created.id, { clientRate: 1234.567, carrierRate: 0.1 }], { cookie: MGR1o, path: '/orders' });
  check('ставка округляется до копеек', o.data?.ok === true && o.data.order.clientRate === 1234.57 && o.data.order.carrierRate === 0.1, JSON.stringify(o.data?.order?.clientRate));
  let dbRates = (await db.query('select "clientRate"::text c, "carrierRate"::text k, pg_typeof("clientRate")::text t from "Order" where id=$1', [created.id])).rows[0];
  check('ставки в БД — numeric с копейками', dbRates.t === 'numeric' && dbRates.c === '1234.57' && dbRates.k === '0.10', JSON.stringify(dbRates));
  o = await action('updateOrder', [created.id, { clientRate: 0.3, carrierRate: 0.1 }], { cookie: MGR1o, path: '/orders' });
  p1 = await page('/orders', MGR1o);
  // 0,30 и 0,10 с НДС 22%: точно 0,20 / 1,22 = 0,1639… × 75 % = 0,1229… → 0,12
  // (как в реестре, 0.15.7; раньше из округлённых 0,25 − 0,08 выходило 0,13).
  check('маржа 0,30 / 0,10 → 0,12 (НДС и издержки, без ошибок округления)', o.data?.ok === true && /data-order-row-margin[^>]*>0,12 ₽/.test(p1.html) && !p1.html.includes('0,1299'), JSON.stringify(o.data?.order?.clientRate));
  o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван' }], { cookie: MGR1o, path: '/orders' });
  o = await action('updateOrder', [created.id, { cargo: 'Чужая правка' }], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не редактирует', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'LOADED'], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не меняет статус', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'LOADED'], { cookie: MGR1o, path: '/orders' });
  check('смена статуса', o.data?.ok === true && o.data.order.status === 'LOADED', JSON.stringify(o.data));
  o = await action('setOrderStatus', [created.id, 'LOADED'], { cookie: ADMIN, path: '/orders' });
  check('админ меняет статус любой заявки', o.data?.ok === true, JSON.stringify(o.data));

  console.log('\n▶ Статусы и страница заявки (0.13)');
  {
    const labels = (await db.query(`select e.enumlabel l from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='OrderStatus' order by e.enumsortorder`)).rows.map((x) => x.l);
    check('в БД ровно 4 статуса заявки', labels.join() === 'NEW,VERIFIED,LOADED,UNLOADED', labels.join());
    for (const old of ['PAID', 'CANCELLED', 'SEARCHING']) {
      o = await action('setOrderStatus', [created.id, old], { cookie: MGR1o, path: '/orders' });
      check(`старый статус ${old} — ошибка`, o.data?.ok === false && o.data.error === 'Некорректный статус', JSON.stringify(o.data));
    }
    const num = created.number;
    let op = await page('/orders', MGR1o);
    check('в списке заявок — ссылка на страницу заявки', op.html.includes(`href="/orders/${num}"`) && !op.html.includes('Отменена') && !op.html.includes('Оплачена'));
    op = await page('/orders?open=' + created.id, MGR1o);
    check('старая ссылка ?open= ведёт на страницу заявки', op.status === 307 && op.location?.endsWith(`/orders/${num}`), `${op.status} ${op.location}`);
    op = await page(`/orders/${num}`, MGR1o);
    const strip = op.html.slice(op.html.indexOf('data-order-status-strip'), op.html.indexOf('</div>', op.html.indexOf('data-order-status-strip')));
    check('страница заявки открывается: шапка, статусы, поля, чаттер', op.status === 200 && op.html.includes('data-order-page') && op.html.includes(`№<!-- -->${num}`)
      && ['Новая', 'Проверена и подписана заявка', 'Машина загрузилась', 'Машина выгрузилась'].every((x) => strip.includes(x))
      && /aria-pressed="true"[^>]*data-status="LOADED"/.test(strip)
      && ['Маршрут', 'Груз и транспорт', 'Исполнитель', 'Позиции заказа'].every((x) => op.html.includes(`data-order-section="${x}"`)) && !op.html.includes('data-order-section="Финансы"')
      && /data-pill-field="UNLOADING-city"[\s\S]{0,600}Тула/.test(op.html) && /lead-chatter["\s]/.test(op.html), op.status);
    check('смена статуса записана в историю заявки', Number((await db.query(`select count(*) from "LeadEvent" where "orderId"=$1 and changes::text like '%Статус заявки №%'`, [created.id])).rows[0].count) > 0);
    check('чаттер заявки: смена статуса есть, «Заявка создана» нет (0.15.2)', !op.html.includes('Заявка создана') && op.html.includes('Машина загрузилась'));
    check('при создании заявки записи «создана» не пишутся (0.15.2)', Number((await db.query(`select count(*) from "LeadEvent" where "leadId"=$1 and (text like 'Создана заявка №%' or text like 'Заявка создана%')`, [greb.id])).rows[0].count) === 0);
    {
      // Старые записи (до 0.15.2) скрыты и в чаттере заявки, и в чаттере лида.
      await db.query(`insert into "LeadEvent" (id, "leadId", "orderId", "authorId", text, "createdAt") values
        ('legacy-created-lead', $1, null, $3, 'Создана заявка №' || $4 || ': Москва → Тула', now()),
        ('legacy-created-order', $1, $2, $3, 'Заявка создана: Москва → Тула', now())`, [greb.id, created.id, m1, num]);
      const po = await page(`/orders/${num}`, MGR1o);
      const pl0 = await page('/leads/' + greb.id, MGR1o);
      check('старые «Заявка создана» / «Создана заявка №N» скрыты в обоих чаттерах',
        !po.html.includes('legacy-created') && !po.html.includes('Заявка создана') && !pl0.html.includes('legacy-created') && !pl0.html.includes(`Создана заявка №${num}`) && pl0.html.includes('data-feed-id='));
      const mo = await action('loadMoreFeed', [greb.id, { createdAt: new Date(Date.now() + 60000).toISOString(), id: 'zzzz' }], { cookie: MGR1o, path: '/leads/' + greb.id });
      check('и при подгрузке ленты лида', mo.data?.ok === true && !mo.data.items.some((x) => String(x.id).startsWith('legacy-created')), JSON.stringify(mo.data?.items?.length));
    }
    // Позиции заказа (0.13.1): цена, налог, «налог исключён», маржа; комментарий — во вкладке «Прочая информация».
    o = await action('updateOrder', [created.id, { clientRate: 132000, carrierRate: 104000 }], { cookie: MGR1o, path: `/orders/${num}` });
    check('новая заявка — НДС 22% у обеих сторон', o.data?.order?.clientVat === 'VAT22' && o.data.order.carrierVat === 'VAT22', JSON.stringify(o.data?.order));
    op = await page(`/orders/${num}`, MGR1o);
    const items = op.html.slice(op.html.indexOf('data-order-items'), op.html.indexOf('data-order-other'));
    check('позиции заказа: продукт, цены, «налог исключён», маржа + 17 213,11 ₽ (как в реестре, 0.15.7)',
      items.includes('Транспортно-экспедиционное обслуживание') && items.includes('Заказчик') && items.includes('Перевозчик')
      && /value="132000"/.test(items) && /value="104000"/.test(items)
      && /data-order-net="client"[^>]*>108\u00a0197 ₽/.test(items) && /data-order-net="carrier"[^>]*>85\u00a0246 ₽/.test(items)
      && /data-order-margin[^>]*>\+ 17\u00a0213,11 ₽/.test(items) && [...items.matchAll(/>(НДС \d+%|Без НДС)<\/option>/g)].map((m) => m[1]).slice(0, 6).join() === 'НДС 22%,Без НДС,НДС 10%,НДС 7%,НДС 5%,НДС 0%',
      items.slice(0, 300));
    check('расшифровки маржи нет (0.14.1) — только итог «Маржа»', !op.html.includes('data-order-calc') && !items.includes('Издержки компании') && !items.includes('Налоговый вычет'));
    const other = op.html.slice(op.html.indexOf('data-order-other'));
    check('«Прочая информация» — комментарий (вкладка скрыта)', /id="order-panel-other"[^>]*hidden=""/.test(op.html) && /aria-label="Комментарий"/.test(other.slice(0, other.indexOf('<script'))));
    o = await action('updateOrder', [created.id, { clientRate: 132000, carrierRate: 104000, clientVat: 'VAT5', carrierVat: 'NONE' }], { cookie: MGR1o, path: `/orders/${num}` });
    let vats = (await db.query('select "clientVat"::text c, "carrierVat"::text k from "Order" where id=$1', [created.id])).rows[0];
    check('налог меняется и хранится в БД', o.data?.ok === true && vats.c === 'VAT5' && vats.k === 'NONE', JSON.stringify(vats));
    o = await action('updateOrder', [created.id, { clientRate: 132000, carrierRate: 104000 }], { cookie: MGR1o, path: `/orders/${num}` });
    vats = (await db.query('select "clientVat"::text c, "carrierVat"::text k from "Order" where id=$1', [created.id])).rows[0];
    check('без поля налога — налог не меняется', o.data?.ok === true && vats.c === 'VAT5' && vats.k === 'NONE', JSON.stringify(vats));
    op = await page(`/orders/${num}`, MGR1o);
    check('«налог исключён» по выбранному налогу (5% и без НДС)', /data-order-net="client"[^>]*>125\u00a0714 ₽/.test(op.html) && /data-order-net="carrier"[^>]*>104\u00a0000 ₽/.test(op.html));
    o = await action('updateOrder', [created.id, { clientVat: 'VAT18' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('неизвестный налог — ошибка', o.data?.error === 'Некорректный налог («Заказчик»)', JSON.stringify(o.data));
    o = await action('updateOrder', [created.id, { clientRate: 1000, carrierRate: 1500 }], { cookie: MGR1o, path: `/orders/${num}` });
    op = await page(`/orders/${num}`, MGR1o);
    // 1000 (НДС 5%) − 1500 (без НДС) = −547,62; при убытке издержки не начисляются.
    check('отрицательная маржа — «− 547,62 ₽», без издержек', /data-order-margin[^>]*>− 547,62 ₽/.test(op.html));
    await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван' }], { cookie: MGR1o, path: `/orders/${num}` });
    op = await page(`/orders/${num}`, MGR1o);
    check('на странице заявки — ссылка на лида и «Назад: Заявки»', op.html.includes(`href="/leads/${greb.id}"`) && op.html.includes('<span class="truncate">Заявки</span>'));
    op = await page(`/orders/${num}?from=lead`, MGR1o);
    check('?from=lead — назад к лиду', op.html.includes(`<span class="truncate">${GREB}</span>`) && !op.html.includes('<span class="truncate">Заявки</span>'));
    op = await page(`/orders/${num}`, MGR2o);
    check('чужой менеджер не открывает заявку', op.html.includes('Нет доступа к заявке') && !op.html.includes('Заводская 2'));
    op = await page('/orders/999999', MGR1o);
    check('несуществующая заявка — 404', op.status === 404, op.status);
    op = await page('/orders/abc', MGR1o);
    check('некорректный номер заявки — 404', op.status === 404, op.status);
    op = await page('/leads/' + greb.id, MGR1o);
    check('из «Заявок клиента» — ссылка на страницу заявки с возвратом', op.html.includes(`href="/orders/${num}?from=lead"`));
    check('в чаттере лида нет смен статуса заявки (0.14) и «Заявка создана»',
      op.html.includes('data-feed-id=') && !op.html.includes('Статус заявки') && !op.html.includes('Заявка создана: Москва'));

    // Чаттер заявки: свои записи и файлы.
    o = await action('addComment', [greb.id, 'Заметка по заявке', [], created.id], { cookie: MGR1o, path: `/orders/${num}` });
    const noteO = o.data?.item?.id;
    check('примечание в чаттер заявки', o.data?.ok === true && (await db.query('select "orderId" from "Comment" where id=$1', [noteO])).rows[0]?.orderId === created.id, JSON.stringify(o.data));
    const otherOrder = (await db.query('select id from "Order" where "leadId"<>$1 limit 1', [greb.id])).rows[0];
    o = await action('addComment', [greb.id, 'Чужая заявка', [], otherOrder.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('заявка другого лида в чаттере — ошибка', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('addComment', [greb.id, 'Не мой лид', [], created.id], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не пишет в чаттер заявки', o.data?.ok === false, JSON.stringify(o.data));
    op = await page(`/orders/${num}`, MGR1o);
    const pl2 = await page('/leads/' + greb.id, MGR1o);
    check('примечание видно в заявке, но не в лиде', op.html.includes('Заметка по заявке') && !pl2.html.includes('Заметка по заявке'));
    const fdo = new FormData();
    fdo.append('file', new Blob(['ТТН'], { type: 'text/plain' }), 'ттн.txt');
    fdo.append('orderId', created.id);
    const upo = await (await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdo, headers: { Cookie: MGR1o } })).json();
    check('файл в чаттер заявки загружен', upo.ok === true && (await db.query('select "orderId" from "Attachment" where id=$1', [upo.attachment?.id])).rows[0]?.orderId === created.id, JSON.stringify(upo));
    const fdx = new FormData();
    fdx.append('file', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
    fdx.append('orderId', otherOrder.id);
    const upx = await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdx, headers: { Cookie: MGR1o } });
    check('файл с заявкой другого лида — 404', upx.status === 404, upx.status);
    o = await action('addComment', [greb.id, 'файл в лид', [upo.attachment.id]], { cookie: MGR1o, path: '/leads/' + greb.id });
    check('файл заявки нельзя приложить в чаттер лида', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('addComment', [greb.id, 'ТТН приложена', [upo.attachment.id], created.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('файл приложен к примечанию заявки', o.data?.ok === true && o.data.item.attachments.length === 1, JSON.stringify(o.data));
    const fileO = path.join(UPLOADS, upo.attachment.id);
    check('файл заявки на диске', fs.existsSync(fileO));
    o = await action('loadMoreFeed', [greb.id, { createdAt: new Date(Date.now() + 60000).toISOString(), id: 'zzzz' }, created.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('лента заявки листается и содержит только её записи', o.data?.ok === true && o.data.items.some((x) => x.id === noteO)
      && !o.data.items.some((x) => x.kind === 'event' && String(x.text).startsWith('Создана заявка')), JSON.stringify(o.data?.items?.length));
    o = await action('deleteFeedItem', [greb.id, 'note', noteO, created.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('удаление записи чаттера заявки', o.data?.ok === true && Number((await db.query('select count(*) from "Comment" where id=$1', [noteO])).rows[0].count) === 0, JSON.stringify(o.data));
    globalThis.__orderFile = fileO;

    console.log('\n▶ Номер, города, тип кузова, прицеп, просмотр картинок (0.14.1)');
    // Точки маршрута (0.15.0): город, улица, ответственный; несколько городов.
    let stopsDb = (await db.query(`select kind::text k, position p, city, street, contact from "OrderStop" where "orderId"=$1 order by kind, position`, [created.id])).rows;
    check('точки маршрута сохранены при создании (0.15.0)', stopsDb.length === 2 && stopsDb[0].k === 'LOADING' && stopsDb[0].city === 'Москва' && stopsDb[0].street === 'Складская 1'
      && stopsDb[1].k === 'UNLOADING' && stopsDb[1].city === 'Тула' && stopsDb[1].contact === 'Пётр, +7 900 555-66-77', JSON.stringify(stopsDb));
    const noStops = Number((await db.query(`select count(*) from "Order" o where not exists (select 1 from "OrderStop" s where s."orderId"=o.id and s.kind='LOADING') or not exists (select 1 from "OrderStop" s where s."orderId"=o.id and s.kind='UNLOADING')`)).rows[0].count);
    check('у всех заявок есть точки загрузки и выгрузки', noStops === 0, noStops);
    const colsLeft = (await db.query(`select column_name c from information_schema.columns where table_name='Order' and column_name in ('loadingAddress','unloadingAddress','loadingCity','unloadingCity')`)).rows;
    check('старых колонок адреса и города нет (0.15.0)', colsLeft.length === 0, JSON.stringify(colsLeft));
    const lStop = created.loadingStops?.[0];
    const uStop = created.unloadingStops?.[0];
    check('в заявке — точки загрузки и выгрузки', lStop?.city === 'Москва' && uStop?.street === 'Заводская 2', JSON.stringify(created.loadingStops));
    o = await action('updateOrderStop', [lStop.id, { city: ' Подольск ' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('город точки меняется', o.data?.ok === true && o.data.order.loadingStops[0].city === 'Подольск' && o.data.order.loadingStops[0].street === 'Складская 1', JSON.stringify(o.data?.order?.loadingStops));
    o = await action('updateOrderStop', [uStop.id, { city: '' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('пустой город точки — null, улица и ответственный на месте', o.data?.ok === true && o.data.order.unloadingStops[0].city === null && o.data.order.unloadingStops[0].contact === 'Пётр, +7 900 555-66-77', JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('updateOrderStop', [uStop.id, { city: 'Тула', street: 'Заводская 2, ворота 3' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('улица точки меняется', o.data?.ok === true && o.data.order.unloadingStops[0].street === 'Заводская 2, ворота 3', JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('updateOrderStop', [lStop.id, { city: 'Г'.repeat(101) }], { cookie: MGR1o, path: `/orders/${num}` });
    check('город длиннее 100 символов — ошибка', o.data?.ok === false && o.data.error === 'Поле «Город загрузки» длиннее 100 символов', JSON.stringify(o.data));
    o = await action('updateOrderStop', [lStop.id, { orderId: 'x' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('чужое поле точки — ошибка', o.data?.error === 'Некорректное поле точки маршрута', JSON.stringify(o.data));
    o = await action('updateOrderStop', [lStop.id, { contact: 'Хакер' }], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не правит точку', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
    o = await action('addOrderStop', [created.id, 'UNLOADING'], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не добавляет город', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
    o = await action('addOrderStop', [created.id, 'MIDDLE'], { cookie: MGR1o, path: `/orders/${num}` });
    check('неизвестный вид точки — ошибка', o.data?.error === 'Некорректная точка маршрута', JSON.stringify(o.data));
    o = await action('addOrderStop', [created.id, 'UNLOADING'], { cookie: MGR1o, path: `/orders/${num}` });
    const uStop2 = o.data?.order?.unloadingStops?.[1];
    check('«+ Добавить город»: вторая точка выгрузки (пустая, в конце)', o.data?.ok === true && o.data.order.unloadingStops.length === 2 && uStop2.city === null && o.data.order.unloadingStops[0].id === uStop.id, JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('updateOrderStop', [uStop2.id, { city: 'Ясногорск', street: 'ул. Ленина, 1', contact: 'Анна, +7 900 123-45-67' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('вторая точка: город, улица, ответственный', o.data?.ok === true && o.data.order.unloadingStops[1].city === 'Ясногорск' && o.data.order.unloadingStops[1].contact === 'Анна, +7 900 123-45-67', JSON.stringify(o.data?.order?.unloadingStops));
    o = await action('deleteOrderStop', [lStop.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('последнюю точку загрузки удалить нельзя', o.data?.error === 'Должна остаться хотя бы одна точка загрузки', JSON.stringify(o.data));
    o = await action('deleteOrderStop', [uStop2.id], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не удаляет точку', o.data?.error === 'Нет доступа к этой заявке', JSON.stringify(o.data));
    // Лимит — 10 точек одного вида.
    for (let k = 0; k < 9; k++) await action('addOrderStop', [created.id, 'LOADING'], { cookie: MGR1o, path: `/orders/${num}` });
    o = await action('addOrderStop', [created.id, 'LOADING'], { cookie: MGR1o, path: `/orders/${num}` });
    let lCount = Number((await db.query(`select count(*) from "OrderStop" where "orderId"=$1 and kind='LOADING'`, [created.id])).rows[0].count);
    check('больше 10 точек загрузки — ошибка', o.data?.error === 'Не больше 10 точек' && lCount === 10, `${JSON.stringify(o.data)} ${lCount}`);
    for (const x of (await db.query(`select id from "OrderStop" where "orderId"=$1 and kind='LOADING' and id<>$2`, [created.id, lStop.id])).rows) {
      await action('deleteOrderStop', [x.id], { cookie: MGR1o, path: `/orders/${num}` });
    }
    lCount = Number((await db.query(`select count(*) from "OrderStop" where "orderId"=$1 and kind='LOADING'`, [created.id])).rows[0].count);
    check('лишние точки удалены', lCount === 1, lCount);
    o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван', vehicleType: 'Рефрижератор' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('тип кузова меняется', o.data?.ok === true && o.data.order.vehicleType === 'Рефрижератор', JSON.stringify(o.data?.order));
    o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван', vehicleType: 'Рефрижератор', hasTrailer: true, trailerPlate: ' ВЕ 1234 50 ' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('прицеп: отметка и номер', o.data?.ok === true && o.data.order.hasTrailer === true && o.data.order.trailerPlate === 'ВЕ 1234 50', JSON.stringify(o.data?.order));
    op = await page(`/orders/${num}`, MGR1o);
    let html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    const route = html.slice(html.indexOf('data-order-section="Маршрут"'), html.indexOf('data-order-section="Груз и транспорт"'));
    // 0.18.0: подсказки городов — из справочника (без datalist).
    const at = (x) => route.indexOf(x);
    const routeParts = {
      pill: /data-pill-field="LOADING-city"[\s\S]{0,400}--tag:#10b981[\s\S]{0,200}Подольск/.test(route),
      street: /aria-label="Улица загрузки"[^>]*value="Складская 1"/.test(route),
      cities: route.includes('data-row="Город выгрузки 1"') && route.includes('data-row="Город выгрузки 2"') && route.includes('aria-label="Изменить: Город выгрузки 2"'),
      street1: /aria-label="Улица выгрузки 1"[^>]*value="Заводская 2, ворота 3"/.test(route),
      contact1: /aria-label="Ответственный на выгрузке 1"[^>]*value="Пётр, \+7 900 555-66-77"/.test(route),
      contact2: /aria-label="Ответственный на выгрузке 2"[^>]*value="Анна, \+7 900 123-45-67"/.test(route),
      order: at('data-row="Город выгрузки 2"') > at('data-row="Город выгрузки 1"') && at('>Ясногорск<') > at('>Тула<'),
      loadDate: at('data-row="Дата загрузки"') > at('data-row="Город загрузки"') && at('data-row="Дата загрузки"') < at('data-row="Город выгрузки 1"'),
      unloadDate: at('data-row="Дата выгрузки"') > at('data-row="Город выгрузки 2"'),
      noList: !route.includes('<datalist'),
    };
    check('маршрут: точки по порядку — город, улица, ответственный; даты после точек (0.15.0)',
      Object.values(routeParts).every(Boolean), JSON.stringify(routeParts));
    check('кнопки «+ Добавить город»; удалить можно только лишнюю точку (0.15.0)',
      route.includes('Добавить город загрузки') && route.includes('Добавить город выгрузки')
      && (route.match(/data-stop-remove/g) ?? []).length === 2 && route.includes('aria-label="Удалить точку: Город выгрузки 2"') && !route.includes('Удалить точку: Город загрузки'));
    check('страница: зелёные пилюли города и кузова, строк адреса без пилюль нет (0.14.2)',
      /data-pill-field="LOADING-city"[\s\S]{0,400}--tag:#10b981[\s\S]{0,200}Подольск/.test(html) && /data-pill-field="UNLOADING-city"[\s\S]{0,400}Тула/.test(html)
      && /data-pill-field="vehicleType"[\s\S]{0,400}--tag:#10b981[\s\S]{0,200}Рефрижератор/.test(html)
      && html.includes('Тип кузова') && !html.includes('Тип ТС')
      && !html.includes('aria-label="Адрес загрузки"') && !html.includes('aria-label="Адрес выгрузки"'), html.slice(html.indexOf('data-pill-field'), html.indexOf('data-pill-field') + 600));
    const executor = html.slice(html.indexOf('data-order-section="Исполнитель"'));
    check('страница: «Есть прицеп» отмечен, номер прицепа — под госномером',
      /<input(?=[^>]*data-order-trailer)(?=[^>]*checked="")[^>]*>/.test(html) && /aria-label="Номер прицепа"[^>]*value="ВЕ 1234 50"/.test(html)
      && executor.indexOf('aria-label="Госномер"') > 0 && executor.indexOf('data-order-trailer') > executor.indexOf('aria-label="Госномер"')
      && executor.indexOf('aria-label="Номер прицепа"') > executor.indexOf('data-order-trailer'));
    // Поиск в шапке фильтрует на клиенте — проверяем, что поля в него входят.
    const filt = fs.readFileSync(path.resolve(ROOT, './src/lib/order-filters.ts'), 'utf8');
    check('поиск заявок учитывает точки маршрута и номер прицепа', ['o.loadingStops', 'o.unloadingStops', 'x.city, x.street, x.contact', 'o.trailerPlate'].every((x) => filt.includes(x)));
    o = await action('deleteOrderStop', [uStop2.id], { cookie: MGR1o, path: `/orders/${num}` });
    check('лишняя точка выгрузки удалена', o.data?.ok === true && o.data.order.unloadingStops.length === 1 && o.data.order.unloadingStops[0].id === uStop.id, JSON.stringify(o.data?.order?.unloadingStops));
    await action('updateOrderStop', [lStop.id, { city: 'Москва' }], { cookie: MGR1o, path: `/orders/${num}` });
    o = await action('updateOrder', [created.id, { clientRate: 90000, driverName: 'Иван', hasTrailer: false, trailerPlate: 'ВЕ 1234 50' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('снятие «Есть прицеп» номер не стирает (0.14.3)', o.data?.ok === true && o.data.order.hasTrailer === false && o.data.order.trailerPlate === 'ВЕ 1234 50', JSON.stringify(o.data?.order));
    op = await page(`/orders/${num}`, MGR1o);
    html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    check('без прицепа — строки «Номер прицепа» нет', !html.includes('aria-label="Номер прицепа"') && !html.includes('ВЕ 1234 50') && /<input(?=[^>]*data-order-trailer)(?![^>]*checked="")[^>]*>/.test(html));
    // Флажок снова (как на странице — без поля номера): номер возвращается.
    o = await action('updateOrder', [created.id, { hasTrailer: true }], { cookie: MGR1o, path: `/orders/${num}` });
    check('флажок «Есть прицеп» снова — номер на месте', o.data?.ok === true && o.data.order.hasTrailer === true && o.data.order.trailerPlate === 'ВЕ 1234 50', JSON.stringify(o.data?.order));
    o = await action('updateOrder', [created.id, { hasTrailer: true, trailerPlate: '' }], { cookie: MGR1o, path: `/orders/${num}` });
    check('номер прицепа стирается только вручную', o.data?.ok === true && o.data.order.trailerPlate === null, JSON.stringify(o.data?.order));
    await action('updateOrder', [created.id, { hasTrailer: false }], { cookie: MGR1o, path: `/orders/${num}` });

    // Номер заявки меняется кликом по номеру в шапке.
    check('номер в шапке — кнопка изменения', /data-order-number[^>]*>№<!-- -->/.test(html) || /title="Изменить номер заявки"/.test(html));
    const taken = (await db.query('select number from "Order" where id<>$1 order by number limit 1', [created.id])).rows[0].number;
    o = await action('setOrderNumber', [created.id, taken], { cookie: MGR1o, path: `/orders/${num}` });
    check('занятый номер — ошибка', o.data?.ok === false && o.data.error === `Заявка №${taken} уже есть — укажите другой номер`, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, 0], { cookie: MGR1o, path: `/orders/${num}` });
    check('номер 0 — ошибка', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, 105], { cookie: MGR2o, path: `/orders/${num}` });
    check('чужой менеджер не меняет номер', o.data?.ok === false, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, num], { cookie: MGR1o, path: `/orders/${num}` });
    check('тот же номер — без изменений и без записи', o.data?.ok === true && Number((await db.query(`select count(*) from "LeadEvent" where "orderId"=$1 and changes::text like '%Номер заявки%'`, [created.id])).rows[0].count) === 0, JSON.stringify(o.data));
    o = await action('setOrderNumber', [created.id, 105], { cookie: MGR1o, path: `/orders/${num}` });
    check('номер изменён на 105', o.data?.ok === true && o.data.order.number === 105, JSON.stringify(o.data));
    op = await page('/orders/105', MGR1o);
    check('заявка открывается по новому номеру, смена номера в чаттер не пишется (0.14.2)', op.status === 200 && op.html.includes('№<!-- -->105') && !op.html.includes('Номер заявки<')
      && Number((await db.query(`select count(*) from "LeadEvent" where "orderId"=$1 and changes::text like '%Номер заявки%'`, [created.id])).rows[0].count) === 0, op.status);
    // Старые записи 0.14.1 о смене номера в чаттере не показываются.
    await db.query(`insert into "LeadEvent" (id, "leadId", "orderId", "authorId", changes, "createdAt") values ('legacy-num-ev', $1, $2, $3, $4::jsonb, now())`,
      [greb.id, created.id, m1, JSON.stringify([{ field: 'Номер заявки', from: '5', to: '105' }])]);
    op = await page('/orders/105', MGR1o);
    check('старая запись «Номер заявки» в чаттере скрыта', op.status === 200 && !op.html.includes('Номер заявки<') && !op.html.includes('data-feed-id="legacy-num-ev"'));
    check('старый номер — 404', (await page(`/orders/${num}`, MGR1o)).status === 404);
    p1 = await page('/leads/' + greb.id, MGR1o);
    check('смена номера не попадает в чаттер лида', !p1.html.includes('Номер заявки') && p1.html.includes('href="/orders/105?from=lead"'));
    o = await action('setOrderNumber', [created.id, num], { cookie: ADMIN, path: '/orders/105' });
    check('админ возвращает прежний номер', o.data?.ok === true && o.data.order.number === num, JSON.stringify(o.data));

    // Картинка в чаттере открывается в просмотрщике, а не в новой вкладке.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const fdi = new FormData();
    fdi.append('file', new Blob([png], { type: 'image/png' }), 'фото.png');
    fdi.append('orderId', created.id);
    const upi = await (await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdi, headers: { Cookie: MGR1o } })).json();
    o = await action('addComment', [greb.id, 'Фото груза', [upi.attachment?.id], created.id], { cookie: MGR1o, path: `/orders/${num}` });
    op = await page(`/orders/${num}`, MGR1o);
    html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    const tile = html.slice(html.lastIndexOf('<a', html.indexOf('data-image-tile')), html.indexOf('data-image-tile') + 40);
    check('картинка в чаттере — плитка просмотрщика без target=_blank', o.data?.ok === true && html.includes('data-image-tile') && !tile.includes('target="_blank"') && tile.includes(`/api/attachments/${upi.attachment?.id}`), tile);
    check('просмотрщик закрыт до клика', !html.includes('data-image-viewer'));
    await action('deleteFeedItem', [greb.id, 'note', o.data?.item?.id, created.id], { cookie: MGR1o, path: `/orders/${num}` });

    // PDF открывается в том же просмотрщике (0.15.3): во фрейме, только на страницах CRM.
    {
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
      const fdp = new FormData();
      fdp.append('file', new Blob([pdf], { type: 'application/pdf' }), 'Договор.pdf');
      fdp.append('orderId', created.id);
      const upp = await (await fetch(`${BASE}/api/leads/${greb.id}/attachments`, { method: 'POST', body: fdp, headers: { Cookie: MGR1o } })).json();
      const pc = await action('addComment', [greb.id, 'Договор', [upp.attachment?.id], created.id], { cookie: MGR1o, path: `/orders/${num}` });
      op = await page(`/orders/${num}`, MGR1o);
      const ph = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
      const ptile = ph.slice(ph.lastIndexOf('<a', ph.indexOf('data-pdf-tile')), ph.indexOf('data-pdf-tile') + 40);
      check('PDF в чаттере — плитка просмотрщика (0.15.3)', pc.data?.ok === true && ptile.includes(`/api/attachments/${upp.attachment?.id}`) && ptile.includes('cursor-zoom-in'), ptile || JSON.stringify(upp));
      const fr = await fetch(`${BASE}/api/attachments/${upp.attachment?.id}`, { headers: { Cookie: MGR1o } });
      check('PDF отдаётся для фрейма: inline, SAMEORIGIN, frame-ancestors self',
        fr.status === 200 && fr.headers.get('content-type') === 'application/pdf' && (fr.headers.get('content-disposition') ?? '').startsWith('inline')
          && fr.headers.get('x-frame-options') === 'SAMEORIGIN' && (fr.headers.get('content-security-policy') ?? '').includes("frame-ancestors 'self'"),
        `${fr.status} ${fr.headers.get('content-type')} ${fr.headers.get('x-frame-options')} ${fr.headers.get('content-security-policy')}`);
      const fr2 = await fetch(`${BASE}/api/attachments/${upp.attachment?.id}`, { headers: { Cookie: MGR2o } });
      check('чужой менеджер PDF не видит', fr2.status === 404, fr2.status);
      check('страницы CRM по-прежнему нельзя встроить (DENY)', op.headers?.get?.('x-frame-options') === 'DENY' || (await fetch(`${BASE}/orders/${num}`, { headers: { Cookie: MGR1o } })).headers.get('x-frame-options') === 'DENY');
      await action('deleteFeedItem', [greb.id, 'note', pc.data?.item?.id, created.id], { cookie: MGR1o, path: `/orders/${num}` });
    }

    console.log('\n▶ Аватар компании (0.14.2)');
    const logoForm = (blob, name) => { const f = new FormData(); f.append('file', blob, name); return f; };
    const postLogo = (cookie, blob, name = 'logo.png') => fetch(`${BASE}/api/leads/${greb.id}/logo`, { method: 'POST', body: logoForm(blob, name), headers: { Cookie: cookie } });
    let lr = await postLogo(MGR2o, new Blob([png], { type: 'image/png' }));
    check('чужой менеджер не загружает аватар — 403', lr.status === 403, lr.status);
    lr = await postLogo(MGR1o, new Blob(['<svg/>'], { type: 'image/png' }), 'x.png');
    check('не картинка (по содержимому) — 400', lr.status === 400 && (await lr.json()).error === 'Нужна картинка PNG, JPG или WebP', lr.status);
    lr = await postLogo(MGR1o, new Blob([png, new Uint8Array(2 * 1024 * 1024)], { type: 'image/png' }));
    check('больше 2 МБ — 413', lr.status === 413, lr.status);
    lr = await postLogo(MGR1o, new Blob([png], { type: 'image/png' }));
    let lj = await lr.json();
    let lk = (await db.query('select "logoKey" k, "logoMime" m from "Lead" where id=$1', [greb.id])).rows[0];
    check('аватар загружен', lr.status === 200 && lj.ok === true && lj.logoUrl === `/api/leads/${greb.id}/logo?v=${lk.k}` && lk.m === 'image/png' && fs.existsSync(path.join(UPLOADS, 'logos', lk.k)), JSON.stringify(lj));
    const firstKey = lk.k;
    let lg = await fetch(`${BASE}${lj.logoUrl}`, { headers: { Cookie: MGR2o } });
    check('аватар виден и другому менеджеру (как название в «Клиентах»)', lg.status === 200 && lg.headers.get('content-type') === 'image/png' && String(lg.headers.get('cache-control')).includes('immutable'), lg.status);
    lg = await fetch(`${BASE}${lj.logoUrl}`, { redirect: 'manual' });
    check('без входа аватар не отдаётся', lg.status !== 200, lg.status);
    op = await page('/leads/' + greb.id, MGR1o);
    check('страница лида: аватар в шапке', op.html.includes(`src="${lj.logoUrl}"`) && op.html.includes('data-company-logo-editor'));
    op = await page('/leads', MGR1o);
    html = op.html.replace(/<script[\s\S]*?<\/script>/g, '');
    check('канбан: аватара на карточке нет (0.14.5)', html.includes(`data-lead-card="${greb.id}"`) && !html.includes(`src="${lj.logoUrl}"`) && !html.includes('data-company-logo'));
    op = await page('/clients', MGR2o);
    check('«Клиенты»: аватар у компании (и у чужой)', op.html.includes(`src="${lj.logoUrl}"`));
    lr = await postLogo(MGR1o, new Blob([png], { type: 'image/png' }), 'new.png');
    lj = await lr.json();
    lk = (await db.query('select "logoKey" k from "Lead" where id=$1', [greb.id])).rows[0];
    check('замена аватара: новый ключ, старый файл удалён', lj.ok === true && lk.k !== firstKey && !fs.existsSync(path.join(UPLOADS, 'logos', firstKey)) && fs.existsSync(path.join(UPLOADS, 'logos', lk.k)));
    lr = await fetch(`${BASE}/api/leads/${greb.id}/logo`, { method: 'DELETE', headers: { Cookie: MGR2o } });
    check('чужой менеджер не удаляет аватар', lr.status === 403, lr.status);
    lr = await fetch(`${BASE}/api/leads/${greb.id}/logo`, { method: 'DELETE', headers: { Cookie: MGR1o } });
    const lkAfter = (await db.query('select "logoKey" k from "Lead" where id=$1', [greb.id])).rows[0];
    check('удаление аватара', lr.status === 200 && lkAfter.k === null && !fs.existsSync(path.join(UPLOADS, 'logos', lk.k)));
    op = await page('/leads/' + greb.id, MGR1o);
    check('без аватара — значок и «Загрузить аватар компании»', !op.html.includes('data-company-logo=') && op.html.includes('aria-label="Загрузить аватар компании"'));
  }

  p1 = await page('/clients', ADMIN);
  check('админ видит всех клиентов', p1.html.includes(GREB) && p1.html.includes('СтройГрупп'));
  p1 = await page('/leads/' + greb.id, MGR1o);
  check('карточка клиента с его заявками', p1.status === 200 && p1.html.includes('Заявки клиента') && p1.html.includes(`data-order-row="${created.number}"`), p1.status);
  p1 = await page('/leads/' + greb.id, MGR2o);
  check('чужой менеджер не видит заявки клиента', p1.html.includes('Нет доступа к карточке клиента') && !p1.html.includes('data-order-row='));
  p1 = await page('/leads', MGR1o);
  check('на доске видно число заявок по лиду', p1.html.includes('title="Заявки по лиду"'));

  o = await action('deleteLead', [greb.id], { cookie: MGR1o });
  check('лид с заявками удалить нельзя', o.data?.ok === false && String(o.data.error).includes('заявки'), JSON.stringify(o.data));
  o = await action('deleteOrder', [created.id], { cookie: MGR2o, path: '/orders' });
  check('чужой менеджер не удаляет заявку', o.data?.ok === false, JSON.stringify(o.data));
  o = await action('deleteOrder', [created.id], { cookie: MGR1o, path: '/orders' });
  check('удаление заявки', o.data?.ok === true, JSON.stringify(o.data));
  check('с заявкой удалены её чаттер и файлы (БД и диск)', Number((await db.query('select (select count(*) from "Comment" where "orderId"=$1) + (select count(*) from "Attachment" where "orderId"=$1) + (select count(*) from "LeadEvent" where "orderId"=$1) n', [created.id])).rows[0].n) === 0
    && !fs.existsSync(globalThis.__orderFile));
  p1 = await page('/clients', MGR1o);
  check('после удаления заявки клиент остаётся в базе', p1.html.includes(GREB));

  console.log('\n▶ 0.14: номер, перевозчик, таблица «Заявки», поиск в шапке');
  {
    const maxNum = Number((await db.query('select max(number) m from "Order"')).rows[0].m);
    const base = { ...input, cargo: null, weightTons: null, vehicleType: null, clientRate: null, carrierRate: null, driverName: null, driverPhone: null, vehiclePlate: null, comment: null };
    let r = await action('createOrder', [greb.id, { ...base, number: maxNum + 1, carrierName: 'ООО «Тест-Перевоз»', carrierInn: '77 0123 4567', carrierContact: 'Олег, +7 900 000-00-01' }], { cookie: MGR1o, path: '/orders' });
    const manual = r.data?.order;
    check('заявка с указанным номером', r.data?.ok === true && manual.number === maxNum + 1 && manual.status === 'NEW', JSON.stringify(r.data));
    check('ИНН и контакт перевозчика сохранены', manual?.carrierInn === '7701234567' && manual.carrierContact === 'Олег, +7 900 000-00-01' && manual.carrierName === 'ООО «Тест-Перевоз»', JSON.stringify(manual));
    r = await action('createOrder', [greb.id, { ...base, number: maxNum + 1 }], { cookie: MGR1o, path: '/orders' });
    check('занятый номер — ошибка', r.data?.error === `Заявка №${maxNum + 1} уже есть — укажите другой номер`, JSON.stringify(r.data));
    for (const bad of [0, -3, 1.5, 'abc']) {
      r = await action('createOrder', [greb.id, { ...base, number: bad }], { cookie: MGR1o, path: '/orders' });
      check(`некорректный номер ${JSON.stringify(bad)} — ошибка`, r.data?.error === 'Номер заявки — целое число от 1', JSON.stringify(r.data));
    }
    r = await action('createOrder', [greb.id, { ...base, carrierInn: '123' }], { cookie: MGR1o, path: '/orders' });
    check('ИНН перевозчика не 10/12 цифр — ошибка', r.data?.error === 'ИНН перевозчика — 10 или 12 цифр', JSON.stringify(r.data));
    // Следующий по порядку номер пропускает занятый вручную.
    await db.query(`select setval(pg_get_serial_sequence('"Order"', 'number'), $1)`, [maxNum]);
    r = await action('createOrder', [greb.id, { ...base, number: null }], { cookie: MGR1o, path: '/orders' });
    const auto = r.data?.order;
    check('номер не указан — следующий, занятый пропущен', r.data?.ok === true && auto.number === maxNum + 2, JSON.stringify(auto?.number));

    let op = await page('/orders', MGR1o);
    const table = op.html.slice(op.html.indexOf('data-orders-table'), op.html.indexOf('</table>'));
    const heads = [...table.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    check('колонки «Заявок»: Номер, Дата создания, Продавец, Клиент, Маршрут, Перевозчик, Статус, Маржа, Всего',
      heads.join('|') === 'Номер|Дата создания|Продавец|Клиент|Маршрут|Перевозчик|Статус|Маржа|Всего', heads.join('|'));
    {
      // Маршрут в списке (0.15.0): «Москва → Владимир» и плашка «+1» за вторую выгрузку.
      const seeded = (await db.query(`select o.number from "Order" o join "OrderStop" s on s."orderId"=o.id where s.kind='UNLOADING' and s.city='Нижний Новгород' limit 1`)).rows[0]?.number;
      const flat = table.replace(/<!-- -->/g, '');
      const rowOf = (n) => { const i = flat.indexOf(`data-order-row="${n}"`); return i < 0 ? '' : flat.slice(i, flat.indexOf('</tr>', i)); };
      const row2 = rowOf(seeded);
      const rowM = rowOf(manual.number);
      check('список: маршрут «Москва → Владимир» и «+1» за лишнюю точку (0.15.0)',
        /data-order-row-route[\s\S]*Москва <span[^>]*>→<\/span> Владимир/.test(row2) && /data-order-row-route-extra[^>]*>\+1</.test(row2),
        row2.slice(row2.indexOf('data-order-row-route'), row2.indexOf('data-order-row-route') + 400));
      check('список: у заявки с одной точкой каждого вида нет «+N»', rowM.includes('data-order-row-route') && rowM.includes('→') && !rowM.includes('data-order-row-route-extra'), rowM.slice(0, 300));
      const foot0 = flat.slice(flat.indexOf('data-orders-totals'));
      check('итоги: colSpan учитывает колонку «Маршрут»', foot0.includes('colSpan="7"') || foot0.includes('colspan="7"'), foot0.slice(0, 200));
    }
    check('в строке — перевозчик и дата создания', table.includes('ООО «Тест-Перевоз»') && /\d{2}\.\d{2}\.\d{4}/.test(table));
    const mine = (await db.query(`select coalesce(sum("clientRate"),0)::numeric(14,2)::text s, count(*)::int n from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1`, [m1])).rows[0];
    const sumText = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: Number(mine.s) % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(Number(mine.s));
    const foot = table.slice(table.indexOf('data-orders-totals')).replace(/<!-- -->/g, '');
    check('итоги внизу таблицы: число заявок и «Всего»', foot.includes(`>${mine.n}</span>`) && new RegExp(`data-orders-total-sum[^>]*>${sumText} ₽`).test(foot) && foot.includes('data-orders-total-margin'), `${mine.n} ${sumText} ${foot.slice(0, 300)}`);
    check('сверху нет поиска, дат загрузки и плашек «Оборот/Маржа»', !op.html.includes('Дата загрузки с') && !op.html.includes('Поиск: №, клиент, адрес, водитель') && !op.html.includes('Оборот: ') && op.html.includes('data-order-status-filter'));
    op = await page('/clients', MGR1o);
    check('«Клиенты»: поиск в шапке, над таблицей поля нет', op.html.includes('aria-label="Поиск клиентов"') && !op.html.includes('Поиск: компания, контакт, телефон, менеджер'));
    op = await page('/profile', MGR1o);
    check('поиск в шапке есть и на других страницах (ведёт к лидам)', op.html.includes('placeholder="Поиск лидов — Enter"'));
    op = await page(`/orders/${manual.number}`, MGR1o);
    check('страница заявки: ИНН и контакт перевозчика', /aria-label="ИНН перевозчика"[^>]*value="7701234567"/.test(op.html) && /aria-label="Контакт перевозчика"[^>]*value="Олег, \+7 900 000-00-01"/.test(op.html));
    o = await action('updateOrder', [manual.id, { carrierInn: '' }], { cookie: MGR1o, path: `/orders/${manual.number}` });
    check('ИНН перевозчика можно очистить', o.data?.ok === true && o.data.order.carrierInn === null, JSON.stringify(o.data?.order?.carrierInn));
    // E-mail перевозчика (0.15.4).
    {
      r = await action('createOrder', [greb.id, { ...base, carrierEmail: '  Info@Perevoz.RU ' }], { cookie: MGR1o, path: '/orders' });
      const em = r.data?.order;
      check('E-mail перевозчика при создании (в нижнем регистре) (0.15.4)', r.data?.ok === true && em.carrierEmail === 'info@perevoz.ru', JSON.stringify(r.data?.order?.carrierEmail ?? r.data));
      r = await action('createOrder', [greb.id, { ...base, carrierEmail: 'не почта' }], { cookie: MGR1o, path: '/orders' });
      check('некорректный e-mail перевозчика при создании — ошибка', r.data?.error === 'Некорректный e-mail перевозчика', JSON.stringify(r.data));
      r = await action('updateOrder', [em.id, { carrierEmail: 'a@b' }], { cookie: MGR1o, path: `/orders/${em.number}` });
      check('некорректный e-mail перевозчика при правке — ошибка', r.data?.error === 'Некорректный e-mail перевозчика', JSON.stringify(r.data));
      r = await action('updateOrder', [em.id, { carrierEmail: 'Logist@Carrier.ru' }], { cookie: MGR1o, path: `/orders/${em.number}` });
      check('E-mail перевозчика меняется на странице заявки', r.data?.ok === true && r.data.order.carrierEmail === 'logist@carrier.ru', JSON.stringify(r.data?.order?.carrierEmail ?? r.data));
      const pe = await page(`/orders/${em.number}`, MGR1o);
      const ex = pe.html.slice(pe.html.indexOf('data-order-section="Исполнитель"'));
      check('строка «E-mail перевозчика» в «Исполнителе» под контактом', /aria-label="E-mail перевозчика"[^>]*value="logist@carrier.ru"/.test(ex) && ex.indexOf('data-row="E-mail перевозчика"') > ex.indexOf('data-row="Контакт перевозчика"'), ex.slice(0, 300));
      r = await action('updateOrder', [em.id, { carrierEmail: '' }], { cookie: MGR1o, path: `/orders/${em.number}` });
      check('E-mail перевозчика можно очистить', r.data?.ok === true && r.data.order.carrierEmail === null, JSON.stringify(r.data?.order?.carrierEmail ?? r.data));
      await action('deleteOrder', [em.id], { cookie: MGR1o, path: '/orders' });
    }

    // Дата создания заявки (0.15.1): при создании и на странице заявки.
    {
      const crmDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' });
      const crmTime = (d) => new Date(d).toLocaleTimeString('sv-SE', { timeZone: 'Asia/Yekaterinburg' });
      const daysAgo = (n) => crmDay(Date.now() - n * 86400000);
      const ru = (day) => day.split('-').reverse().join('.');
      const today = daysAgo(0);
      check('без даты создания — сегодня (0.15.1)', crmDay(manual.createdAt) === today, manual.createdAt);
      r = await action('createOrder', [greb.id, { ...base, createdAt: daysAgo(20) }], { cookie: MGR1o, path: '/orders' });
      const dated = r.data?.order;
      check('заявка с датой создания в прошлом', r.data?.ok === true && crmDay(dated.createdAt) === daysAgo(20), JSON.stringify(r.data?.order?.createdAt ?? r.data));
      r = await action('createOrder', [greb.id, { ...base, createdAt: daysAgo(-1) }], { cookie: MGR1o, path: '/orders' });
      check('дата создания позже сегодняшней — ошибка', r.data?.error === 'Дата создания не может быть позже сегодняшней', JSON.stringify(r.data));
      for (const bad of ['2026-02-30', '03.12.2026', 5]) {
        r = await action('createOrder', [greb.id, { ...base, createdAt: bad }], { cookie: MGR1o, path: '/orders' });
        check(`некорректная дата создания ${JSON.stringify(bad)} — ошибка`, r.data?.error === '«Дата создания» — некорректная дата', JSON.stringify(r.data));
      }
      const timeBefore = crmTime(manual.createdAt);
      const eventsBefore = Number((await db.query('select count(*) from "LeadEvent" where "orderId"=$1', [manual.id])).rows[0].count);
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(5)], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('дату создания можно изменить; время суток прежнее', r.data?.ok === true && crmDay(r.data.order.createdAt) === daysAgo(5) && crmTime(r.data.order.createdAt) === timeBefore, JSON.stringify(r.data?.order?.createdAt ?? r.data));
      const eventsAfter = Number((await db.query('select count(*) from "LeadEvent" where "orderId"=$1', [manual.id])).rows[0].count);
      check('смена даты создания не пишется в чаттер', eventsAfter === eventsBefore, `${eventsBefore} → ${eventsAfter}`);
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(-2)], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('новая дата создания в будущем — ошибка', r.data?.error === 'Дата создания не может быть позже сегодняшней', JSON.stringify(r.data));
      r = await action('setOrderCreatedAt', [manual.id, ''], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('пустая дата создания — ошибка', r.data?.error === 'Укажите дату создания', JSON.stringify(r.data));
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(1)], { cookie: MGR2o, path: `/orders/${manual.number}` });
      check('чужой менеджер не меняет дату создания', r.data?.error === 'Нет доступа к этой заявке', JSON.stringify(r.data));
      r = await action('setOrderCreatedAt', [manual.id, daysAgo(3)], { cookie: ADMIN, path: `/orders/${manual.number}` });
      check('Admin меняет дату создания', r.data?.ok === true && crmDay(r.data.order.createdAt) === daysAgo(3), JSON.stringify(r.data?.order?.createdAt ?? r.data));
      r = await action('updateOrder', [manual.id, { createdAt: daysAgo(1) }], { cookie: MGR1o, path: `/orders/${manual.number}` });
      check('дата создания через updateOrder — ошибка', r.data?.error === 'Некорректное поле заявки', JSON.stringify(r.data));
      const dbDay = crmDay((await db.query('select "createdAt" c from "Order" where id=$1', [manual.id])).rows[0].c);
      check('дата создания сохранена в БД', dbDay === daysAgo(3), dbDay);
      let pg = await page(`/orders/${manual.number}`, MGR1o);
      const sub = pg.html.slice(pg.html.indexOf('data-order-subtitle'), pg.html.indexOf('data-order-subtitle') + 1500).replace(/<!-- -->/g, '');
      const ruMonth = new Date(`${daysAgo(3)}T12:00:00+05:00`).toLocaleString('ru-RU', { timeZone: 'Asia/Yekaterinburg', day: '2-digit', month: 'short', year: 'numeric' });
      check('шапка заявки: «Создана …» — кнопка с новой датой', /<button[^>]*data-order-created[^>]*>Создана /.test(sub) && sub.includes(ruMonth), `${ruMonth} ${sub.slice(0, 400)}`);
      const route0 = pg.html.slice(pg.html.indexOf('data-order-section="Маршрут"'));
      check('карточка «Маршрут»: первая строка «Дата заявки» с датой (0.15.2)',
        new RegExp(`aria-label="Дата заявки"[^>]*value="${daysAgo(3)}"`).test(route0) && route0.indexOf('data-row="Дата заявки"') > 0 && route0.indexOf('data-row="Дата заявки"') < route0.indexOf('data-row="Город загрузки"'),
        route0.slice(0, 600));
      pg = await page('/orders', MGR1o);
      const flat = pg.html.replace(/<!-- -->/g, '');
      const at = flat.indexOf(`data-order-row="${manual.number}"`);
      const row = at < 0 ? '' : flat.slice(at, flat.indexOf('</tr>', at));
      check('список: «Дата создания» — новая дата', row.includes(ru(daysAgo(3))), row.slice(0, 400));
      if (dated) await action('deleteOrder', [dated.id], { cookie: MGR1o, path: '/orders' });
    }

    // Копия заявки (0.15.3): все поля и точки, новый номер, «Новая», сегодня, без чаттера.
    {
      await action('updateOrder', [manual.id, { carrierEmail: 'oleg@perevoz.ru', cargo: 'Плитка', weightTons: 12.5, volumeM3: 40, vehicleType: 'Тент', clientRate: 132000, carrierRate: 104000, carrierVat: 'NONE', driverName: 'Иван', driverPhone: '+7 900 111-22-33', vehiclePlate: 'А001АА 77', hasTrailer: true, trailerPlate: 'АВ 1234 77', comment: 'Хрупкое', loadingDate: '2026-12-10', unloadingDate: '2026-12-11' }], { cookie: MGR1o, path: `/orders/${manual.number}` });
      await action('setOrderStatus', [manual.id, 'LOADED'], { cookie: MGR1o, path: `/orders/${manual.number}` });
      const src = (await action('addOrderStop', [manual.id, 'UNLOADING'], { cookie: MGR1o, path: `/orders/${manual.number}` })).data?.order;
      const extra = src?.unloadingStops?.[1];
      if (extra) await action('updateOrderStop', [extra.id, { city: 'Ясногорск', street: 'Лесная 3', contact: 'Анна' }], { cookie: MGR1o, path: `/orders/${manual.number}` });
      const before = (await action('updateOrder', [manual.id, {}], { cookie: MGR1o, path: `/orders/${manual.number}` })).data?.order;
      const leadEvents0 = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [greb.id])).rows[0].count);
      const maxBefore = Number((await db.query('select max(number) m from "Order"')).rows[0].m);
      r = await action('copyOrder', [manual.id], { cookie: MGR1o, path: `/orders/${manual.number}` });
      const copy = r.data?.order;
      const pick = (o) => o && JSON.stringify({
        f: ['cargo', 'weightTons', 'volumeM3', 'vehicleType', 'clientRate', 'carrierRate', 'clientVat', 'carrierVat', 'carrierName', 'carrierInn', 'carrierContact', 'carrierEmail', 'hasTrailer', 'trailerPlate', 'driverName', 'driverPhone', 'vehiclePlate', 'comment', 'loadingDate', 'unloadingDate'].map((k) => o[k]),
        l: o.loadingStops.map((x) => [x.city, x.cityId, x.street, x.contact]),
        u: o.unloadingStops.map((x) => [x.city, x.cityId, x.street, x.contact]),
        c: o.client.id,
      });
      check('копия заявки: новый номер, «Новая», сегодня (0.15.3)', r.data?.ok === true && copy.id !== manual.id && copy.number > maxBefore && copy.status === 'NEW'
        && new Date(copy.createdAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' }) === new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Yekaterinburg' }), JSON.stringify(r.data?.order ? { n: copy.number, s: copy.status, c: copy.createdAt } : r.data));
      check('копия: все поля, точки маршрута по порядку и клиент совпадают', before && copy && pick(copy) === pick(before) && copy.unloadingStops.length === 2, `${pick(before)}\n${pick(copy)}`);
      const copyEvents = Number((await db.query('select (select count(*) from "LeadEvent" where "orderId"=$1) + (select count(*) from "Comment" where "orderId"=$1) + (select count(*) from "Attachment" where "orderId"=$1) n', [copy?.id])).rows[0].n);
      const leadEvents1 = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [greb.id])).rows[0].count);
      check('копия: чаттер и файлы не копируются, в чаттеры ничего не пишется', copyEvents === 0 && leadEvents1 === leadEvents0, `${copyEvents} ${leadEvents0}→${leadEvents1}`);
      check('исходная заявка не изменилась', pick((await action('updateOrder', [manual.id, {}], { cookie: MGR1o, path: `/orders/${manual.number}` })).data?.order) === pick(before));
      r = await action('copyOrder', [manual.id], { cookie: MGR2o, path: `/orders/${manual.number}` });
      check('чужой менеджер не копирует заявку', r.data?.error === 'Нет доступа к этой заявке', JSON.stringify(r.data));
      r = await action('copyOrder', ['nope'], { cookie: MGR1o, path: '/orders' });
      check('копия несуществующей заявки — ошибка', r.data?.error === 'Заявка не найдена', JSON.stringify(r.data));
      const pgc = await page(`/orders/${manual.number}`, MGR1o);
      check('кнопка «Копировать заявку» слева от статусов', pgc.html.includes('data-order-copy') && pgc.html.indexOf('data-order-copy') < pgc.html.indexOf('data-order-status-strip') && pgc.html.includes('Копировать заявку'));
      if (copy) await action('deleteOrder', [copy.id], { cookie: MGR1o, path: '/orders' });
    }

    // Листание заявок «‹ N из M ›» (0.15.5): как в «Заявках» (новые сверху).
    {
      const nums = (await db.query(`select o.number from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1 order by o.number desc`, [m1])).rows.map((x) => x.number);
      const flat = (h) => h.replace(/<!-- -->/g, '');
      const pagerOf = (h) => { const f = flat(h); const i = f.indexOf('data-order-pager'); return i < 0 ? '' : f.slice(f.lastIndexOf('<div', i), f.indexOf('</div>', i) + 6); };
      const mid = Math.min(1, nums.length - 1);
      let pp = await page(`/orders/${nums[mid]}`, MGR1o);
      let pg = pagerOf(pp.html);
      check(`заявки листаются: «${mid + 1} из ${nums.length}» и соседи (0.15.5)`, nums.length >= 3 && pg.includes(`${mid + 1} из ${nums.length}`)
        && pg.includes(`href="/orders/${nums[mid - 1]}"`) && pg.includes(`href="/orders/${nums[mid + 1]}"`) && pg.includes('aria-label="Соседние заявки"')
        && pg.includes(`title="Предыдущая заявка: №${nums[mid - 1]}"`), pg);
      pp = await page(`/orders/${nums[0]}`, MGR1o);
      pg = pagerOf(pp.html);
      check('на первой (самой новой) заявке «‹» неактивна', pg.includes(`1 из ${nums.length}`) && !pg.includes('data-pager="prev"') && pg.includes('title="Это первая заявка"') && pg.includes(`href="/orders/${nums[1]}"`), pg);
      pp = await page(`/orders/${nums[nums.length - 1]}`, MGR1o);
      pg = pagerOf(pp.html);
      check('на последней заявке «›» неактивна', pg.includes(`${nums.length} из ${nums.length}`) && !pg.includes('data-pager="next"') && pg.includes('title="Это последняя заявка"'), pg);
      pp = await page(`/orders/${nums[mid]}`, ADMIN);
      check('Admin листает заявки менеджера этой заявки', pagerOf(pp.html).includes(`${mid + 1} из ${nums.length}`), pagerOf(pp.html));
      pp = await page(`/orders/${nums[mid]}`, MGR2o);
      check('чужой менеджер: нет доступа и нет листания', pp.html.includes('Нет доступа к заявке') && !pp.html.includes('data-order-pager'));
      const lid = (await db.query(`select o."leadId" id, count(*) over (partition by o."leadId") c from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1 order by c desc, o.number desc limit 1`, [m1])).rows[0].id;
      const ln = (await db.query(`select number from "Order" where "leadId"=$1 order by number desc`, [lid])).rows.map((x) => x.number);
      pp = await page(`/orders/${ln[0]}?from=lead`, MGR1o);
      pg = pagerOf(pp.html);
      check(`из карточки лида — только заявки клиента («1 из ${ln.length}»), ссылки с ?from=lead`, pg.includes(`1 из ${ln.length}`)
        && (ln.length < 2 || pg.includes(`href="/orders/${ln[1]}?from=lead"`)) && ln.length < nums.length, `${ln.join()} | ${pg}`);
      pp = await page('/leads/' + greb.id, MGR1o);
      // Маржа как в рабочем реестре (0.15.7): точно, без промежуточных
      // округлений, одно округление до копеек в конце.
      for (const [cr, kr, kv, want] of [[124000, 96000, 'NONE', '4\u00a0229,51'], [80000, 67000, 'VAT22', '7\u00a0991,80']]) {
        r = await action('createOrder', [greb.id, { ...base, clientRate: cr, carrierRate: kr, carrierVat: kv }], { cookie: MGR1o, path: '/orders' });
        const rm = r.data?.order;
        const rp = await page(`/orders/${rm?.number}`, MGR1o);
        const rl = flat((await page('/orders', MGR1o)).html);
        const rrow = rl.slice(rl.indexOf(`data-order-row="${rm?.number}"`), rl.indexOf('</tr>', rl.indexOf(`data-order-row="${rm?.number}"`)));
        check(`маржа ${cr} / ${kr} (${kv}) = ${want.replace('\u00a0', ' ')} ₽ на странице и в списке (как в реестре, 0.15.7)`,
          new RegExp(`data-order-margin[^>]*>\\+ ${want} ₽`).test(flat(rp.html)) && new RegExp(`data-order-row-margin[^>]*>${want} ₽`).test(rrow), rrow.slice(rrow.indexOf('data-order-row-margin'), rrow.indexOf('data-order-row-margin') + 200));
        if (rm) await action('deleteOrder', [rm.id], { cookie: MGR1o, path: '/orders' });
      }
      // Итоги маржи (с 0.15.8; в 0.16.0 — «по месяцам»): внутри месяца точные
      // маржи складываются и округляются один раз. 4 заявки 130 000 (НДС 22%) /
      // 100 000 (Без НДС), все сегодня (один месяц): строка 4 918,0328 → 4 918,03;
      // сумма строк 19 672,12, итог месяца 19 672,1311 → 19 672,13.
      {
        r = await action('createLead', [{ company: 'ООО «Итоги маржи»', phone: '+7 900 111-22-33' }], { cookie: MGR1o });
        const tl = r.data?.lead;
        const made = [];
        for (let i = 0; i < 4; i++) {
          r = await action('createOrder', [tl?.id, { ...base, clientRate: 130000, carrierRate: 100000, carrierVat: 'NONE' }], { cookie: MGR1o, path: '/orders' });
          if (r.data?.order) made.push(r.data.order);
        }
        const lp = flat((await page('/leads/' + tl?.id, MGR1o)).html);
        check('итог маржи клиента за месяц — точный (19 672,13 при строках по 4 918,03)', made.length === 4
          && (lp.match(/data-order-row-margin[^>]*>4\u00a0918,03 ₽/g) ?? []).length === 4 && />19\u00a0672,13 ₽</.test(lp), lp.slice(lp.indexOf('Маржа'), lp.indexOf('Маржа') + 300));
        const cp = flat((await page('/clients', MGR1o)).html);
        const crow = tileOf(cp, tl?.id);
        check('плитка «Клиентов» — без маржи и оборота (0.16.2)', crow.length > 0 && !crow.includes('19\u00a0672,13') && !crow.includes('Маржа') && !crow.includes('Оборот'), crow.slice(-800));
        for (const o of made) await action('deleteOrder', [o.id], { cookie: MGR1o, path: '/orders' });
        if (tl) await action('deleteLead', [tl.id], { cookie: MGR1o });
      }

      // Итоги «по месяцам» (0.16.0) на 20 заявках рабочего реестра (только суммы):
      // месяцы 4 868,85 / 94 635,25 / 99 762,30 / 42 676,23 / 9 762,30 → 251 704,93.
      {
        const REG = {
          '2026-08': [['NONE', 86000, 64000]],
          '2026-09': [['NONE', 110000, 73000], ['VAT22', 250000, 210000], ['VAT22', 230000, 200000], ['VAT22', 100000, 90000], ['VAT22', 230000, 200000], ['VAT22', 80000, 70000], ['VAT22', 80000, 67000]],
          '2026-10': [['VAT22', 80000, 67000], ['NONE', 270000, 190000], ['NONE', 270000, 190000], ['NONE', 270000, 190000], ['NONE', 12000, 6000], ['VAT22', 230000, 200000]],
          '2026-11': [['VAT22', 45000, 40000], ['VAT22', 149000, 130000], ['NONE', 185000, 139000], ['VAT22', 170000, 140000]],
          '2026-12': [['VAT22', 16000, 7000], ['NONE', 63000, 46000]],
        };
        const WANT = { '2026-08': '4\u00a0868,85', '2026-09': '94\u00a0635,25', '2026-10': '99\u00a0762,30', '2026-11': '42\u00a0676,23', '2026-12': '9\u00a0762,30' };
        r = await action('createLead', [{ company: 'ООО «Реестр»', phone: '+7 900 222-33-44', inn: '7712345678', contactName: 'Пётр Реестров' }], { cookie: MGR1o });
        const rl = r.data?.lead;
        const made = [];
        for (const [month, rows] of Object.entries(REG)) {
          for (const [i, [kv, cr, kr]] of rows.entries()) {
            r = await action('createOrder', [rl?.id, { ...base, clientRate: cr, carrierRate: kr, carrierVat: kv, createdAt: `${month}-0${i + 1}` }], { cookie: MGR1o, path: '/orders' });
            if (r.data?.order) made.push(r.data.order);
          }
        }
        check('20 заявок реестра созданы с датами авг.–дек. 2026', made.length === 20 && made.every((o) => /^2026-(08|09|10|11|12)/.test(crmMonth(o.createdAt))), JSON.stringify(made.map((o) => o.createdAt).slice(0, 3)));
        const lp = flat((await page('/leads/' + rl?.id, MGR1o)).html);
        check('карточка клиента: маржа «по месяцам» 251 704,93 (сумма строк — 251 704,91)', />251\u00a0704,93 ₽</.test(lp), lp.slice(lp.indexOf('>Маржа<'), lp.indexOf('>Маржа<') + 200));
        // Тег клиента (0.16.2) — виден на плитке всем.
        r = await action('createLeadTag', [{ leadId: rl?.id, name: 'Реестровый', color: 'teal' }], { cookie: MGR1o, path: '/leads/' + rl?.id });
        check('тег клиенту «Реестр» добавлен', r.data?.ok === true, JSON.stringify(r.data));
        const regTagId = r.data?.tag?.id;
        const cp = flat((await page('/clients', MGR1o)).html);
        const crow = tileOf(cp, rl?.id);
        // Плитки «Клиентов» (0.16.1–0.16.2): по умолчанию — плитки; на плитке
        // компания, контакт, ИНН, теги, телефон, последняя заявка, менеджер;
        // этапа, сумм и итогов над плитками нет.
        check('«Клиенты» открываются плитками, переключатель «Плитки / Список»', cp.includes('data-client-tiles') && !cp.includes('data-clients-list')
          && /aria-pressed="true"[^>]*data-view-option="tiles"/.test(cp) && /aria-pressed="false"[^>]*data-view-option="list"/.test(cp) && cp.includes('aria-label="Вид списка клиентов"'));
        check('плитка: компания, контакт, ИНН, тег, телефон', crow.includes('>ООО «Реестр»<') && crow.includes('>Пётр Реестров<') && />7712345678</.test(crow.slice(crow.indexOf('data-client-inn')))
          && crow.includes('data-client-tags') && crow.includes('>Реестровый<') && crow.includes('+7 900 222-33-44'), crow.slice(0, 900));
        check('плитка: дата последней заявки и менеджер, открывается', crow.includes('Заявка 02.12.2026') && crow.includes('title="Менеджер"') && crow.includes('role="link"') && crow.includes('tabindex="0"'), crow.slice(-500));
        check('плитка: без этапа, заявок, в работе, оборота и маржи (0.16.2)', !/data-client-(orders|active|turnover|margin)/.test(crow) && !crow.includes('>Новый<') && !crow.includes('В работе') && !crow.includes('251\u00a0704,93') && !crow.includes('2\u00a0926\u00a0000'), crow.slice(0, 1500));
        const tilesArea = cp.slice(cp.indexOf('aria-label="Вид списка клиентов"'), cp.indexOf('data-client-tiles'));
        check('над плитками нет итогов (0.16.2), подсказка про чужих', !tilesArea.includes('Показано:') && !tilesArea.includes('Оборот:') && !tilesArea.includes('Маржа:')
          && tilesArea.includes('карточку клиента другого менеджера открыть нельзя'), tilesArea.replace(/<[^>]+>/g, ' ').slice(0, 300));
        const cpM2 = flat((await page('/clients', MGR2o)).html);
        const ftile = tileOf(cpM2, rl?.id);
        check('чужая плитка: замок, не открывается, сумм и числа заявок нет в данных', ftile.includes('aria-disabled="true"') && ftile.includes('Клиент другого менеджера — карточка недоступна')
          && !ftile.includes('role="link"') && !cpM2.includes('251\u00a0704,93') && !cpM2.includes('2926000') && !/\\"ordersCount\\":20/.test(cpM2) && ftile.includes('>ООО «Реестр»<'), ftile.slice(0, 600));
        check('чужая плитка: телефон и дата последней заявки видны (0.16.3)', ftile.includes('+7 900 222-33-44') && ftile.includes('Заявка 02.12.2026'), ftile.slice(-700));
        check('чужая плитка: контакт, ИНН и теги видны (0.16.2)', ftile.includes('>Пётр Реестров<') && />7712345678</.test(ftile.slice(ftile.indexOf('data-client-inn'))) && ftile.includes('>Реестровый<'), ftile.slice(0, 1200));
        const cpA = flat((await page('/clients', ADMIN)).html);
        check('Admin видит ИНН на плитке любого клиента', /data-client-inn[^]*?>7712345678</.test(tileOf(cpA, rl?.id)));
        check('поиск в шапке «Клиентов» — и по ИНН', cp.includes('placeholder="Поиск: компания, ИНН, телефон…"'));
        const ctotal = await marginByMonthFromDb(`l."assignedManagerId"=$1`, [m1]);
        // «Заявки»: итог по всем заявкам менеджера — «по месяцам».
        const op2 = flat((await page('/orders', MGR1o)).html);
        const foot2 = op2.slice(op2.indexOf('data-orders-totals'));
        check(`итог маржи «Заявок» — «по месяцам» (${kopText(ctotal.total).replace(/\u00a0/g, ' ')} ₽)`, new RegExp(`data-orders-total-margin[^>]*>${kopText(ctotal.total)} ₽`).test(foot2), foot2.slice(0, 400));
        // «Аналитика»: строки месяцев и итог.
        const an = flat((await page('/analytics', MGR1o)).html);
        const rowOf = (h, m) => { const i = h.indexOf(`data-month-row="${m}"`); return i < 0 ? '' : h.slice(i, h.indexOf('</tr>', i)); };
        check('«Аналитика»: таблица по месяцам, новые сверху', an.includes('data-monthly-table') && an.indexOf('data-month-row="2026-12"') < an.indexOf('data-month-row="2026-11"') && an.indexOf('data-month-row="2026-09"') < an.indexOf('data-month-row="2026-08"') && an.includes('>Сентябрь 2026<'));
        const okMonths = ['2026-08', '2026-09', '2026-10', '2026-11'].every((m) => {
          const row = rowOf(an, m);
          return new RegExp(`data-month-margin[^>]*>${WANT[m]} ₽`).test(row) && new RegExp(`data-month-count[^>]*>${REG[m].length}<`).test(row);
        });
        check('«Аналитика»: маржа и число заявок авг.–ноя. как в листах реестра', okMonths, ['2026-08', '2026-09', '2026-10', '2026-11'].map((m) => `${m}: ` + rowOf(an, m).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).join(' || '));
        const sep = rowOf(an, '2026-09');
        check('«Аналитика»: оборот и % маржи месяца (сентябрь: 1 080 000 ₽, 8,8 %)', /data-month-turnover[^>]*>1\u00a0080\u00a0000 ₽/.test(sep) && /data-month-percent[^>]*>8,8 %/.test(sep), sep);
        const dec = rowOf(an, '2026-12');
        check('«Аналитика»: декабрь и итог — «по месяцам» по всем заявкам менеджера', new RegExp(`data-month-margin[^>]*>${kopText(ctotal.byMonth.get('2026-12'))} ₽`).test(dec) && new RegExp(`data-total-margin[^>]*>${kopText(ctotal.total)} ₽`).test(an), `${kopText(ctotal.byMonth.get('2026-12'))} ${kopText(ctotal.total)} ${an.slice(an.indexOf('data-monthly-totals'), an.indexOf('data-monthly-totals') + 500)}`);
        check('«Аналитика»: месяц ведёт в «Заявки» за этот месяц', an.includes('href="/orders?month=2026-09"'));
        const sepOrders = flat((await page('/orders?month=2026-09', MGR1o)).html);
        const sepFoot = sepOrders.slice(sepOrders.indexOf('data-orders-totals'));
        check('«Заявки» за сентябрь: 7 заявок, маржа 94 635,25, плашка месяца со сбросом', sepOrders.includes('data-orders-month="2026-09"') && sepOrders.includes('Месяц: Сентябрь 2026') && sepOrders.includes('aria-label="Показать все месяцы"')
          && (sepOrders.match(/data-order-row="/g) ?? []).length === 7 && /data-orders-total-margin[^>]*>94\u00a0635,25 ₽/.test(sepFoot), sepFoot.slice(0, 300));
        const badMonth = await page('/orders?month=2026-13', MGR1o);
        check('некорректный месяц — все заявки без плашки', badMonth.status === 200 && !badMonth.html.includes('data-orders-month='));
        const anAdmin = flat((await page(`/analytics?manager=${m1}`, ADMIN)).html);
        check('Admin: «Аналитика» менеджера — тот же итог, ссылки с ?manager', new RegExp(`data-total-margin[^>]*>${kopText(ctotal.total)} ₽`).test(anAdmin) && anAdmin.includes(`href="/orders?month=2026-09&amp;manager=${m1}"`) && anAdmin.includes('id="manager-filter"'));
        const all = await marginByMonthFromDb('true', []);
        const anAll = flat((await page('/analytics', ADMIN)).html);
        check('Admin: «Аналитика» всех менеджеров — итог «по месяцам»', new RegExp(`data-total-margin[^>]*>${kopText(all.total)} ₽`).test(anAll), kopText(all.total));
        const anM2 = flat((await page('/analytics', MGR2o)).html);
        check('менеджер видит в «Аналитике» только свои заявки', anM2.includes('data-monthly-table') ? !anM2.includes('data-month-row="2026-09"') : anM2.includes('Заявок пока нет'));
        check('поиск в шапке «Аналитики» ищет месяцы', an.includes('Поиск: месяц, год…'));
        for (const o of made) await action('deleteOrder', [o.id], { cookie: MGR1o, path: '/orders' });
        if (rl) await action('deleteLead', [rl.id], { cookie: MGR1o });
        if (regTagId) await action('deleteTag', [regTagId], { cookie: MGR1o, path: '/leads' });
      }
      check('пейджер лида по-прежнему на месте', pp.html.includes('data-lead-pager') && pp.html.includes('aria-label="Соседние лиды"'));
    }
    for (const x of [manual, auto]) await action('deleteOrder', [x.id], { cookie: MGR1o, path: '/orders' });
    const orphan = Number((await db.query(`select count(*) from "OrderStop" where "orderId" = any($1)`, [[manual.id, auto.id]])).rows[0].count);
    check('точки маршрута удаляются вместе с заявкой (0.15.0)', orphan === 0, orphan);
  }

  for (const path of ['/icon.svg', '/favicon.ico', '/apple-icon.png']) {
    const res = await fetch(BASE + path, { redirect: 'manual' });
    check(`значок ${path} доступен без входа`, res.status === 200, res.status);
  }
}
