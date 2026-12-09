// Автотест, часть 12: 0.18.0–0.18.1: справочник и экран «Города».
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, action, check, db, login, page, userId } from '../lib.mjs';

console.log('\n▶ 0.18.0: справочник городов');
{
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  const aId = await userId('calls-a@detroid.ru');
  const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
  const city = async (name, region) => (await db.query(`select id from "City" where name=$1 and region is not distinct from $2`, [name, region])).rows[0]?.id;
  const MSK = await city('Москва', null);
  const KLEN = await city('Кировск', 'Ленинградская обл');
  const KMUR = await city('Кировск', 'Мурманская обл');
  const KOR = await city('Королёв', 'Московская обл');

  const counts = (await db.query(`select count(*)::int n, count(*) filter (where source='SEED')::int seed, count(distinct "fiasId")::int fias from "City"`)).rows[0];
  check('справочник: 1117 городов HFLabs, ФИАС уникален', counts.n === 1117 && counts.seed === 1117 && counts.fias === 1117, JSON.stringify(counts));
  check('Москва — без региона, с координатами; два Кировска', !!MSK && !!KLEN && !!KMUR && !!KOR
    && (await db.query(`select lat, lon from "City" where id=$1`, [MSK])).rows[0].lat > 55);
  const seedStops = (await db.query(`select count(*)::int n, count("cityId")::int linked from "OrderStop" s join "Order" o on o.id=s."orderId" where o.number <= 4`)).rows[0];
  check('seed: точки демо-заявок связаны со справочником', seedStops.n > 0 && seedStops.linked === seedStops.n, JSON.stringify(seedStops));

  let r = await action('listCityOptions', [], { cookie: B.cookie, path: '/orders' });
  const list = r.data?.cities ?? [];
  check('подсказки: весь справочник любому менеджеру, крупные первыми', r.data?.ok === true && list.length === 1117 && list[0].name === 'Москва' && list[1].name === 'Санкт-Петербург',
    JSON.stringify(list.slice(0, 2)));
  check('подсказка — название, регион, население, написания (без координат и ФИАС)', JSON.stringify(Object.keys(list.find((c) => c.id === KMUR) ?? {}).sort()) === JSON.stringify(['aliases', 'id', 'name', 'population', 'region'])
    && list.find((c) => c.id === KMUR).region === 'Мурманская обл');
  r = await action('listCityOptions', [], { path: '/orders' });
  check('подсказки без входа — нет', r.data?.ok !== true && !r.data?.cities);

  // Создание заявки: выбор из подсказок, однозначное название, ввод вручную.
  const mk = async (extra) => (await action('createOrder', [leadA.id, { status: 'NEW', ...extra }], { cookie: A.cookie, path: '/orders' })).data;
  r = await mk({ loadingStops: [{ city: '  г. москва ' }, { city: 'Кировск', cityId: KMUR }], unloadingStops: [{ city: 'Кировск' }, { city: 'Мой склад', cityId: 'nope-id' }] });
  const o1 = r?.order;
  const [l1, l2] = o1?.loadingStops ?? [];
  const [u1, u2] = o1?.unloadingStops ?? [];
  check('однозначное название связывается само, текст — как в справочнике', r?.ok === true && l1.city === 'Москва' && l1.cityId === MSK && l1.cityRegion === null, JSON.stringify(l1));
  check('выбранный из подсказок город: id и регион', l2?.city === 'Кировск' && l2.cityId === KMUR && l2.cityRegion === 'Мурманская обл', JSON.stringify(l2));
  check('неоднозначное название (два Кировска) без выбора — не из справочника', u1?.city === 'Кировск' && u1.cityId === null, JSON.stringify(u1));
  check('ввод вручную разрешён; несуществующий id не связывается', u2?.city === 'Мой склад' && u2.cityId === null, JSON.stringify(u2));
  r = await mk({ loadingStops: [{ city: 'Тула', cityId: 123 }], unloadingStops: [{ city: 'Тверь' }] });
  check('некорректный id города — ошибка', r?.ok === false && r.error === 'Некорректный город', JSON.stringify(r));

  // Правка точки на странице заявки.
  const up = async (stopId, patch, cookie = A.cookie) => (await action('updateOrderStop', [stopId, patch], { cookie, path: `/orders/${o1.number}` })).data;
  r = await up(u1.id, { city: 'КОРОЛЕВ' });
  check('правка: «КОРОЛЕВ» → «Королёв» из справочника', r?.ok === true && r.order.unloadingStops[0].city === 'Королёв' && r.order.unloadingStops[0].cityId === KOR
    && r.order.unloadingStops[0].cityRegion === 'Московская обл', JSON.stringify(r?.order?.unloadingStops?.[0] ?? r));
  r = await up(u1.id, { street: 'ул. Новая, 1' });
  check('правка улицы не сбрасывает город справочника', r?.order?.unloadingStops?.[0]?.cityId === KOR && r.order.unloadingStops[0].street === 'ул. Новая, 1');
  r = await up(u1.id, { city: 'Кировск', cityId: KLEN });
  check('выбор другого Кировска — другой город справочника', r?.order?.unloadingStops?.[0]?.cityId === KLEN && r.order.unloadingStops[0].cityRegion === 'Ленинградская обл');
  r = await up(u1.id, { cityId: KMUR });
  check('id города без названия — ошибка, точка не меняется', r?.ok === false && r.error === 'Некорректный город'
    && (await db.query(`select "cityId" from "OrderStop" where id=$1`, [u1.id])).rows[0].cityId === KLEN, JSON.stringify(r));
  r = await up(u1.id, { city: 'Склад у реки' });
  check('ввод вручную вместо города справочника — связь снимается', r?.order?.unloadingStops?.[0]?.city === 'Склад у реки' && r.order.unloadingStops[0].cityId === null);
  r = await up(l2.id, { city: null });
  check('очистка города — без города справочника', r?.ok === true && r.order.loadingStops[1].city === null && r.order.loadingStops[1].cityId === null);
  r = await up(l2.id, { city: 'Кировск', cityId: KMUR }, B.cookie);
  check('чужой менеджер не правит точку', r?.ok === false && r.error === 'Нет доступа к этой заявке', JSON.stringify(r));
  await up(l2.id, { city: 'Кировск', cityId: KMUR });

  // Страница заявки: регион у города справочника, отметка у введённого вручную.
  let p = await page(`/orders/${o1.number}`, A.cookie);
  const html = p.html.replace(/<script[\s\S]*?<\/script>/g, '');
  const pill = (field, n) => { const parts = html.split(`data-pill-field="${field}"`); return (parts[n] ?? '').slice(0, 1500); };
  check('страница: у города справочника — регион мелко', pill('LOADING-city', 2).includes('data-city-region') && pill('LOADING-city', 2).includes('Мурманская обл'), pill('LOADING-city', 2).slice(0, 600));
  check('страница: Москва — без региона и без отметки', !pill('LOADING-city', 1).includes('data-city-region') && !pill('LOADING-city', 1).includes('data-city-manual'));
  check('страница: введённый вручную — «не из справочника»', pill('UNLOADING-city', 1).includes('data-city-manual') && pill('UNLOADING-city', 1).includes('не из справочника'), pill('UNLOADING-city', 1).slice(0, 600));
  check('страница: подсказок-datalist городов больше нет', !html.includes('order-stop-cities'));

  // Направления: группа — город справочника; два Кировска — разные направления.
  const N = { carrierName: 'ООО «Города-18»', carrierRate: 50000, carrierVat: 'NONE' };
  const d1 = (await mk({ ...N, loadingStops: [{ city: 'Кировск', cityId: KLEN }], unloadingStops: [{ city: 'москва' }] }))?.order;
  const d2 = (await mk({ ...N, loadingStops: [{ city: 'Кировск', cityId: KMUR }], unloadingStops: [{ city: 'г. Москва' }] }))?.order;
  const d3 = (await mk({ ...N, loadingStops: [{ city: 'Кировск', cityId: KMUR }], unloadingStops: [{ city: 'МОСКВА' }] }))?.order;
  check('заявки для направлений созданы', !!(d1 && d2 && d3));
  p = await page('/carriers?view=directions', B.cookie);
  const rowOf = (h, attr, id) => { const i = h.indexOf(`${attr}="${id}"`); return i < 0 ? '' : h.slice(i, h.indexOf('</tr>', i)); };
  const tripsIn = (row) => (row.match(/data-d-trips(?:="[^"]*")?[^>]*>(\d+)</) || [])[1];
  const rLen = rowOf(p.html, 'data-direction', `id:${KLEN}→id:${MSK}`);
  const rMur = rowOf(p.html, 'data-direction', `id:${KMUR}→id:${MSK}`);
  check('направления: два Кировска — два направления (1 и 2 рейса)', tripsIn(rLen) === '1' && tripsIn(rMur) === '2', `${rLen.slice(0, 200)} | ${rMur.slice(0, 200)}`);
  check('регион — подсказка при наведении на город', rMur.includes('title="Мурманская обл"') && rLen.includes('title="Ленинградская обл"'));
  check('«москва», «г. Москва», «МОСКВА» — один город «Москва»', rMur.includes('>Москва<') && !rMur.includes('МОСКВА'));

  // Копия заявки — с городами справочника.
  r = await action('copyOrder', [o1.id], { cookie: A.cookie, path: `/orders/${o1.number}` });
  check('копия заявки сохраняет города справочника', r.data?.ok === true && r.data.order.loadingStops[0].cityId === MSK && r.data.order.loadingStops[1].cityId === KMUR
    && r.data.order.unloadingStops[0].cityId === null, JSON.stringify(r.data?.order?.loadingStops));

  // Подготовка БД при выкатке (prepare-db): DDL совпадает с db push — проверка в коде.
  const prep = fs.readFileSync(path.resolve(ROOT, './prisma/prepare-db.ts'), 'utf8');
  check('prepare-db: шаг 9 создаёт City, cityId, индексы и внешний ключ', ['CREATE TABLE "City"', '"City_fiasId_key"', '"City_nameKey_idx"', '"OrderStop_cityId_idx"', '"OrderStop_cityId_fkey"', 'ON DELETE SET NULL', 'seedCities', 'linkStopsToCities'].every((x) => prep.includes(x)));
}

console.log('\n▶ 0.18.1: экран «Города»');
{
  const A = await login('calls-a@detroid.ru', 'CallsPass123');
  const B = await login('calls-b@detroid.ru', 'CallsPass123');
  const aId = await userId('calls-a@detroid.ru');
  const bId = await userId('calls-b@detroid.ru');
  const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
  const leadB = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [bId])).rows[0];
  const city = async (name, region) => (await db.query(`select id from "City" where name=$1 and region is not distinct from $2`, [name, region])).rows[0]?.id;
  const SPB = await city('Санкт-Петербург', null);
  const KALUGA = await city('Калуга', 'Калужская обл');
  const MSK = await city('Москва', null);
  const mk = async (cookie, leadId, loading, unloading) => (await action('createOrder', [leadId, { status: 'NEW', loadingStops: loading.map((c) => ({ city: c })), unloadingStops: unloading.map((c) => ({ city: c })) }], { cookie, path: '/orders' })).data?.order;
  const o1 = await mk(A.cookie, leadA.id, ['Питер'], ['Тверь']);
  const o2 = await mk(A.cookie, leadA.id, ['г. питер'], ['Шушары']);
  const o3 = await mk(B.cookie, leadB.id, ['Питер'], ['Ворсино']);
  check('заявки с написаниями не из справочника созданы', !!(o1 && o2 && o3) && o1.loadingStops[0].cityId === null);
  const C = (name, ...args) => action(name, args, { cookie: B.cookie, path: '/cities' });
  const stopOf = async (orderId, kind = 'LOADING') => (await db.query(`select s.id, s.city, s."cityId" from "OrderStop" s where s."orderId"=$1 and kind=$2 order by position limit 1`, [orderId, kind])).rows[0];

  // Экран. По умолчанию (0.19.3) — «В заявках»; «Не из справочника» — ?view=manual.
  const p0 = await page('/cities', B.cookie);
  const html0 = p0.html.replace(/<script[\s\S]*?<\/script>/g, '');
  const tabOrder = [...html0.matchAll(/data-cities-tab="(\w+)"/g)].map((m) => m[1]).join(',');
  check('0.19.3: вкладки по порядку «В заявках» → «Не из справочника» → «Весь справочник»', tabOrder === 'used,manual,all', tabOrder);
  check('0.19.3: /cities открывает «В заявках»', p0.status === 200 && html0.includes('data-cities="used"')
    && /data-cities-tab="used"[^>]*aria-current="page"|aria-current="page"[^>]*data-cities-tab="used"/.test(html0)
    && /data-cities-tab="used"[^>]*href="\/cities"/.test(html0) && /data-cities-tab="manual"[^>]*href="\/cities\?view=manual"/.test(html0), html0.slice(html0.indexOf('data-cities-tabs'), html0.indexOf('data-cities-tabs') + 900));
  check('0.19.3: старый адрес ?view=used — тоже «В заявках»', (await page('/cities?view=used', B.cookie)).html.includes('data-cities="used"'));
  let p = await page('/cities?view=manual', B.cookie);
  const html = p.html.replace(/<script[\s\S]*?<\/script>/g, '');
  const sp = (key) => { const i = html.indexOf(`data-spelling="${key}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</tr>', i)); };
  check('/cities?view=manual у менеджера: вкладка «Не из справочника»', p.status === 200 && html.includes('data-cities="manual"')
    && /data-cities-tab="manual"[^>]*aria-current="page"|aria-current="page"[^>]*data-cities-tab="manual"/.test(html), p.status);
  check('«Питер» и «г. питер» — одна строка, 3 заявки (и чужие), «также: питер»', /data-s-count[^>]*>3</.test(sp('питер')) && sp('питер').includes('>Питер<') && sp('питер').includes('также: <!-- -->питер'), sp('питер').slice(0, 500));
  check('кнопки «Объединить» и «В справочник»', sp('питер').includes('data-s-merge') && sp('питер').includes('data-s-add'));
  check('в меню — «Города»', html.includes('href="/cities"') && />Города</.test(html));
  check('поиск в шапке на «Городах»', html.includes('Поиск: город, регион, написание…'));
  check('/cities без входа — на вход', [302, 303, 307].includes((await page('/cities')).status));
  check('«Весь справочник» — 1117 городов, «В заявках» — с Москвой', (await page('/cities?view=all', A.cookie)).html.split('data-city-row=').length - 1 >= 1117
    && (await page('/cities?view=used', A.cookie)).html.includes(`data-city-row="${MSK}"`));

  // Объединение написания (любой менеджер, в том числе чужие заявки).
  let r = await C('mergeCitySpelling', 'питер', SPB);
  check('«Питер» → Санкт-Петербург: изменено в 3 заявках', r.data?.ok === true && r.data.count === 3, JSON.stringify(r.data));
  const s1 = await stopOf(o1.id), s2 = await stopOf(o2.id), s3 = await stopOf(o3.id);
  check('текст заменён и точки связаны (в т. ч. «г. питер» и чужие заявки)', [s1, s2, s3].every((s) => s.city === 'Санкт-Петербург' && s.cityId === SPB), JSON.stringify([s1, s2, s3]));
  const alias = (await db.query(`select id, name, "cityId" from "CityAlias" where "nameKey"='питер'`)).rows[0];
  check('написание запомнено: «Питер» → Санкт-Петербург', alias?.cityId === SPB && alias.name === 'Питер', JSON.stringify(alias));
  r = await C('mergeCitySpelling', 'питер', SPB);
  check('повторное объединение — «уже нет»', r.data?.ok === false && r.data.error.includes('уже нет'), JSON.stringify(r.data));
  const o4 = await mk(A.cookie, leadA.id, ['ПИТЕР'], ['Тверь']);
  check('новая заявка с «ПИТЕР» связывается сама', o4?.loadingStops[0].city === 'Санкт-Петербург' && o4.loadingStops[0].cityId === SPB, JSON.stringify(o4?.loadingStops));
  r = await C('listCityOptions');
  check('в подсказках у Санкт-Петербурга — «Питер»', JSON.stringify(r.data?.cities?.find((c) => c.id === SPB)?.aliases) === '["Питер"]');
  p = await page('/cities?view=used', B.cookie);
  check('«В заявках»: у Санкт-Петербурга написание «Питер» с «×»', p.html.includes(`data-alias="${alias.id}"`) && p.html.includes('Забыть написание «Питер»'));
  check('«Не из справочника»: «питер» больше нет', !(await page('/cities?view=manual', B.cookie)).html.includes('data-spelling="питер"'));

  // Своё место из написания.
  r = await C('createCity', { name: 'г. Шушары', region: 'Ленинградская обл' }, 'шушары');
  const SHU = r.data?.id;
  check('«В справочник»: место «Шушары» добавлено и связано с 1 заявкой', r.data?.ok === true && r.data.count === 1, JSON.stringify(r.data));
  const shu = (await db.query(`select name, region, source::text from "City" where id=$1`, [SHU])).rows[0];
  const s2u = await stopOf(o2.id, 'UNLOADING');
  check('место: без «г.», регион, «своё»; точка связана', shu?.name === 'Шушары' && shu.region === 'Ленинградская обл' && shu.source === 'MANUAL' && s2u.cityId === SHU && s2u.city === 'Шушары', JSON.stringify([shu, s2u]));
  r = await C('createCity', { name: 'шушары', region: 'ленинградская обл' });
  check('дубль (то же название и регион) — ошибка', r.data?.ok === false && r.data.error.includes('уже есть в справочнике'), JSON.stringify(r.data));
  r = await C('createCity', { name: 'Питер', region: '' });
  check('название, которое — другое написание города, — ошибка', r.data?.ok === false && r.data.error.includes('другое написание города «Санкт-Петербург»'), JSON.stringify(r.data));
  r = await C('createCity', { name: '  ', region: '' });
  check('пустое название — ошибка', r.data?.ok === false && r.data.error === 'Укажите название');
  r = await C('createCity', { name: 'Шушары', region: 'Московская обл' });
  const SHU2 = r.data?.id;
  check('то же название в другом регионе — можно', r.data?.ok === true && r.data.count === 0);
  r = await C('deleteCity', SHU2);
  check('неиспользуемое своё место удаляется', r.data?.ok === true && !(await db.query(`select 1 from "City" where id=$1`, [SHU2])).rows.length);

  // «Добавить место» с нуля: заявки с однозначным названием связываются сами.
  r = await C('createCity', { name: 'Ворсино', region: 'Калужская обл' });
  const VOR = r.data?.id;
  check('«Добавить место»: «Ворсино» — связано с 1 заявкой', r.data?.ok === true && r.data.count === 1 && (await stopOf(o3.id, 'UNLOADING')).cityId === VOR, JSON.stringify(r.data));
  r = await C('updateCity', VOR, { name: 'Ворсино (индустриальный парк)', region: 'Калужская обл' });
  check('переименование своего места меняет текст в заявках', r.data?.ok === true && r.data.count === 1 && (await stopOf(o3.id, 'UNLOADING')).city === 'Ворсино (индустриальный парк)', JSON.stringify(r.data));
  r = await C('deleteCity', VOR);
  check('место из заявок не удаляется', r.data?.ok === false && r.data.error.includes('есть в заявках (1)'), JSON.stringify(r.data));
  r = await C('updateCity', MSK, { name: 'Мск', region: '' });
  const r2 = await C('deleteCity', MSK);
  const r3 = await C('mergeCity', MSK, KALUGA);
  check('города начального списка не меняются, не удаляются и не объединяются', r.data?.ok === false && r2.data?.ok === false && r3.data?.ok === false
    && r.data.error.includes('менять нельзя') && (await db.query(`select name from "City" where id=$1`, [MSK])).rows[0].name === 'Москва', JSON.stringify([r.data, r2.data, r3.data]));

  // Объединение своего места с городом справочника.
  r = await C('mergeCity', VOR, VOR);
  check('объединение с самим собой — ошибка', r.data?.ok === false);
  r = await C('mergeCity', VOR, KALUGA);
  const s3u = await stopOf(o3.id, 'UNLOADING');
  check('место объединено с Калугой: заявки перешли, место удалено', r.data?.ok === true && r.data.count === 1 && s3u.cityId === KALUGA && s3u.city === 'Калуга'
    && !(await db.query(`select 1 from "City" where id=$1`, [VOR])).rows.length, JSON.stringify([r.data, s3u]));
  const vAlias = (await db.query(`select id, "cityId" from "CityAlias" where "nameKey"='ворсино (индустриальный парк)'`)).rows[0];
  check('название места запомнено как написание Калуги', vAlias?.cityId === KALUGA);
  r = await C('deleteCityAlias', vAlias.id);
  check('«×» у написания — забыто, заявки не меняются', r.data?.ok === true && !(await db.query(`select 1 from "CityAlias" where id=$1`, [vAlias.id])).rows.length && (await stopOf(o3.id, 'UNLOADING')).city === 'Калуга');

  // Без входа — ничего.
  const before = (await db.query(`select count(*)::int n from "City"`)).rows[0].n;
  r = await action('createCity', [{ name: 'Хакерово', region: '' }], { path: '/cities' });
  const r4 = await action('mergeCitySpelling', ['тверь', MSK], { path: '/cities' });
  check('без входа — не добавить и не объединить', r.data?.ok !== true && r4.data?.ok !== true && (await db.query(`select count(*)::int n from "City"`)).rows[0].n === before
    && (await stopOf(o1.id, 'UNLOADING')).city === 'Тверь');
}
