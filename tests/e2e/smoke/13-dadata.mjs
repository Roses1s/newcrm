// Автотест, часть 13: 0.18.2–0.18.3: подсказки DaData (имитация).
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import http from 'node:http';
import { BASE, action, check, db, login, page, userId } from '../lib.mjs';

console.log('\n▶ 0.18.2–0.18.3: подсказки DaData — города и компании (имитация)');
{
  const PORT = Number(process.env.E2E_DADATA_PORT ?? 0);
  const KEY = process.env.E2E_DADATA_KEY ?? '';
  if (!PORT || !KEY) {
    check('имитация DaData настроена (E2E_DADATA_PORT, E2E_DADATA_KEY; сайт запущен с DADATA_SUGGEST_URL)', false);
  } else {
    // Имитация suggest/address: «янин…» — посёлок Янино-1, «бугр…» — деревня Бугры, «сбой…» — ошибка 500.
    const hits = [];
    const run = Math.random().toString(36).slice(2, 8);
    const FY = `smoke-fias-yan-${run}`, FB = `smoke-fias-bug-${run}`;
    const sugg = (name, type, fias, area, lat, lon) => ({ value: name, data: { region_with_type: 'Ленинградская обл', region_type: 'обл', area_with_type: area, city: null, settlement: name, settlement_type_full: type, settlement_fias_id: fias, fias_id: fias, geo_lat: lat, geo_lon: lon } });
    const mock = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        let q = {};
        try { q = JSON.parse(body); } catch { /* пусто */ }
        hits.push({ path: req.url, auth: req.headers.authorization, body: q });
        const text = String(q.query ?? '').toLowerCase();
        if (text.startsWith('сбой')) { res.writeHead(500); return res.end('{}'); }
        if (req.url === '/suggest/party') {
          const party = (inn, name, status, extra = {}) => ({ value: name, data: { inn, type: inn.length === 12 ? 'INDIVIDUAL' : 'LEGAL', branch_type: 'MAIN', name: { short_with_opf: name }, state: { status }, ...extra } });
          const parties = /^\d+$/.test(text)
            ? [party(text, 'ООО "СМОУК ТРАНС"', 'ACTIVE', { management: { name: 'Петров Пётр Петрович', post: 'ГЕНЕРАЛЬНЫЙ ДИРЕКТОР' }, address: { value: 'г Казань, ул Баумана, д 1', data: { city: 'Казань' } } })]
            : text.startsWith('ромаш') ? [party('7701000001', 'ООО "РОМАШКА"', 'ACTIVE'), party('500100732259', 'ИП Ромашкин Иван Иванович', 'LIQUIDATED')] : [];
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ suggestions: parties }));
        }
        const suggestions = text.startsWith('янин') ? [sugg('Янино-1', 'поселок', FY, 'Всеволожский р-н', '59.9466', '30.5627')]
          : text.startsWith('бугр') ? [sugg('Бугры', 'деревня', FB, 'Всеволожский р-н', '60.0662', '30.3911')] : [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ suggestions }));
      });
    });
    await new Promise((ok) => mock.listen(PORT, '127.0.0.1', ok));
    try {
      const A = await login('calls-a@detroid.ru', 'CallsPass123');
      const B = await login('calls-b@detroid.ru', 'CallsPass123');
      const aId = await userId('calls-a@detroid.ru');
      const leadA = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
      const rnd = Array.from({ length: 5 }, () => 'абвгдежзиклмнопрстуф'[Math.floor(Math.random() * 20)]).join('');
      const suggest = async (q, cookie = A.cookie) => {
        const res = await fetch(`${BASE}/api/cities/suggest?q=${encodeURIComponent(q)}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
        const text = await res.text();
        let json; try { json = JSON.parse(text); } catch { /* не JSON */ }
        return { status: res.status, json, text };
      };

      let n = hits.length;
      let r = await suggest(`Янино ${rnd}`, null);
      check('без входа — на вход, DaData не спрашиваем', [302, 303, 307].includes(r.status) && hits.length === n, r.status);
      n = hits.length;
      const q = `Янино ${rnd}`;
      r = await suggest(q);
      const it = r.json?.items?.[0];
      check('подсказка DaData: Янино-1, поселок, регион с районом; без координат и лишнего', r.json?.ok === true && r.json.enabled === true && r.json.items.length === 1
        && JSON.stringify(it) === JSON.stringify({ fiasId: FY, name: 'Янино-1', region: 'Ленинградская обл, Всеволожский р-н', kind: 'поселок' }), r.text.slice(0, 300));
      const h = hits[n];
      check('сервер спросил DaData со своим ключом: Token, границы город…посёлок, текст ввода', hits.length === n + 1 && h.path === '/suggest/address' && h.auth === `Token ${KEY}`
        && h.body.query === q && h.body.from_bound?.value === 'city' && h.body.to_bound?.value === 'settlement', JSON.stringify(h));
      await suggest(`г. ЯНИНО ${rnd.toUpperCase()}`);
      await suggest(q);
      check('тот же ввод (регистр, «г.») — из кэша, лимит не тратится', hits.length === n + 1, hits.length - n);
      r = await suggest('ян');
      check('короче 3 букв — DaData не спрашиваем', r.json?.ok === true && r.json.items.length === 0 && hits.length === n + 1);
      r = await suggest(`Сбой ${rnd}`);
      check('DaData ответила ошибкой — пустой список, сайт работает', r.status === 200 && r.json?.ok === true && r.json.items.length === 0 && hits.length === n + 2);

      // Ключ не уходит в браузер: ни в ответах, ни в страницах, ни в скриптах.
      const pages = [await page('/cities', A.cookie), await page('/orders', A.cookie), await page('/leads', A.cookie), await page('/carriers', A.cookie)];
      const scripts = [...new Set(pages.flatMap((p) => [...p.html.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1])))];
      const bodies = await Promise.all(scripts.map(async (src) => (await fetch(BASE + src)).text()));
      check(`ключ DaData не попадает в браузер (страницы и ${scripts.length} скриптов)`, scripts.length > 3 && ![r.text, ...pages.map((p) => p.html), ...bodies].some((t) => t.includes(KEY)));
      check('скрипты знают /api/cities/suggest, /api/companies/suggest и «Подсказки: DaData»', bodies.some((t) => t.includes('/api/cities/suggest'))
        && bodies.some((t) => t.includes('/api/companies/suggest')) && bodies.some((t) => t.includes('Подсказки: DaData')));

      // Выбор подсказки в заявке: город сохраняется в справочник.
      const C = (name, ...args) => action(name, args, { cookie: B.cookie, path: '/cities' });
      r = await C('addDadataCity', 'smoke-fias-unknown');
      check('неизвестная подсказка — «устарела», без города', r.data?.ok === false && r.data.error.includes('устарела') && !(await db.query(`select 1 from "City" where "fiasId"='smoke-fias-unknown'`)).rows.length, JSON.stringify(r.data));
      r = await C('addDadataCity', FY);
      const YAN = r.data?.city?.id;
      const yan = (await db.query(`select name, region, source::text, lat, lon from "City" where id=$1`, [YAN])).rows[0];
      check('выбор подсказки: Янино-1 в справочнике (DaData, регион, координаты)', r.data?.ok === true && r.data.city.name === 'Янино-1' && JSON.stringify(r.data.city.aliases) === '[]'
        && yan?.source === 'DADATA' && yan.region === 'Ленинградская обл, Всеволожский р-н' && Math.abs(yan.lat - 59.9466) < 1e-6 && Math.abs(yan.lon - 30.5627) < 1e-6, JSON.stringify([r.data, yan]));
      r = await action('addDadataCity', [FY], { cookie: A.cookie, path: '/orders' });
      check('повторный выбор (другой менеджер) — тот же город, без дубля', r.data?.ok === true && r.data.city.id === YAN
        && (await db.query(`select count(*)::int n from "City" where "fiasId"=$1`, [FY])).rows[0].n === 1);
      const order = (await action('createOrder', [leadA.id, { status: 'NEW', loadingStops: [{ city: 'Янино-1', cityId: YAN }], unloadingStops: [{ city: 'Тверь' }] }], { cookie: A.cookie, path: '/orders' })).data?.order;
      check('заявка с городом из DaData связана со справочником', order?.loadingStops[0].cityId === YAN && order.loadingStops[0].city === 'Янино-1', JSON.stringify(order?.loadingStops));
      r = await C('listCityOptions');
      check('город из DaData — в подсказках справочника у всех', !!r.data?.cities?.some((c) => c.id === YAN));
      const u = await C('updateCity', YAN, { name: 'Янино', region: '' });
      const d = await C('deleteCity', YAN);
      const m = await C('mergeCity', YAN, (await db.query(`select id from "City" where name='Тверь'`)).rows[0].id);
      check('город из DaData не меняется, не удаляется и не объединяется', u.data?.ok === false && d.data?.ok === false && m.data?.ok === false && u.data.error.includes('DaData')
        && (await db.query(`select name from "City" where id=$1`, [YAN])).rows[0]?.name === 'Янино-1', JSON.stringify([u.data, d.data, m.data]));
      const all = (await page('/cities?view=all', B.cookie)).html;
      const row = all.slice(all.indexOf(`data-city-row="${YAN}"`), all.indexOf('</tr>', all.indexOf(`data-city-row="${YAN}"`)));
      check('«Весь справочник»: отметка «DaData», не «своё место»', row.includes('data-c-dadata') && !row.includes('data-c-own'), row.slice(0, 300));

      // «В справочник» из подсказки DaData: написание связывается, данные — из DaData.
      const o2 = (await action('createOrder', [leadA.id, { status: 'NEW', loadingStops: [{ city: 'Бугры' }], unloadingStops: [{ city: 'Тверь' }] }], { cookie: A.cookie, path: '/orders' })).data?.order;
      check('заявка с «Бугры» — не из справочника', o2?.loadingStops[0].cityId === null);
      r = await C('createCity', { name: 'Бугры', region: '' }, 'бугры', FB);
      check('«В справочник» без показанной подсказки — «устарела»', r.data?.ok === false && r.data.error.includes('устарела'), JSON.stringify(r.data));
      await suggest(`Бугры ${rnd}`, B.cookie);
      r = await C('createCity', { name: 'Что угодно', region: 'Не тот' }, 'бугры', FB);
      const bug = (await db.query(`select id, name, region, source::text, lat from "City" where "fiasId"=$1`, [FB])).rows[0];
      const s2 = (await db.query(`select city, "cityId" from "OrderStop" where "orderId"=$1 and kind='LOADING'`, [o2?.id])).rows[0];
      check('«В справочник» из DaData: название и регион из подсказки, заявка связана', r.data?.ok === true && r.data.count === 1 && bug?.name === 'Бугры'
        && bug.region === 'Ленинградская обл, Всеволожский р-н' && bug.source === 'DADATA' && bug.lat > 60 && s2?.cityId === bug.id, JSON.stringify([r.data, bug, s2]));
      r = await C('createCity', { name: 'Бугры', region: '' }, null, FB);
      check('тот же город из DaData второй раз — «уже есть в справочнике»', r.data?.ok === false && r.data.error.includes('уже есть в справочнике'), JSON.stringify(r.data));

      const before = (await db.query(`select count(*)::int n from "City"`)).rows[0].n;
      r = await action('addDadataCity', [FY], { path: '/orders' });
      check('без входа — город из DaData не добавить', r.data?.ok !== true && (await db.query(`select count(*)::int n from "City"`)).rows[0].n === before);

      // 0.18.3: компании по ИНН или названию.
      const company = async (q, cookie = A.cookie) => {
        const res = await fetch(`${BASE}/api/companies/suggest?q=${encodeURIComponent(q)}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
        const text = await res.text();
        let json; try { json = JSON.parse(text); } catch { /* не JSON */ }
        return { status: res.status, json, text };
      };
      const INN = '77' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
      n = hits.length;
      r = await company(INN, null);
      check('компании без входа — на вход, DaData не спрашиваем', [302, 303, 307].includes(r.status) && hits.length === n, r.status);
      r = await company(INN.slice(0, 9));
      check('неполный ИНН (9 цифр) — DaData не спрашиваем', r.json?.ok === true && r.json.items.length === 0 && hits.length === n);
      r = await company(INN);
      const co = r.json?.items?.[0];
      check('ИНН → компания: «ООО "СМОУК ТРАНС"», город, руководитель с должностью, действующая', r.json?.ok === true && r.json.enabled === true && r.json.items.length === 1
        && JSON.stringify(co) === JSON.stringify({ inn: INN, name: 'ООО "СМОУК ТРАНС"', city: 'Казань', director: 'Петров Пётр Петрович, генеральный директор', status: 'ACTIVE' }), r.text.slice(0, 300));
      const hp = hits[n];
      check('запрос компаний: /party с ключом, только головные, ИНН без пробелов', hits.length === n + 1 && hp.path === '/suggest/party' && hp.auth === `Token ${KEY}`
        && hp.body.query === INN && JSON.stringify(hp.body.branch_type) === '["MAIN"]', JSON.stringify(hp));
      await company(`${INN.slice(0, 4)} ${INN.slice(4)}`);
      check('тот же ИНН с пробелом — из кэша', hits.length === n + 1);
      r = await company(`Ромашка ${rnd}`);
      check('название → компании; у ликвидированной — состояние, у ИП без руководителя', r.json?.items?.length === 2 && r.json.items[1].status === 'LIQUIDATED'
        && r.json.items[1].director === null && r.json.items[0].name === 'ООО "РОМАШКА"' && hits.length === n + 2 && hits[n + 1].body.query === `Ромашка ${rnd}`, r.text.slice(0, 300));
      check('ответ компаний без ключа', !r.text.includes(KEY));

      // Выбор подсказки: лид — название и ИНН одним сохранением; заявка — перевозчик в справочник.
      const lead2 = (await db.query('select id from "Lead" where "assignedManagerId"=$1 order by "createdAt" limit 1', [aId])).rows[0];
      r = await action('updateLead', [{ id: lead2.id, company: co.name, inn: co.inn }], { cookie: A.cookie, path: '/leads/' + lead2.id });
      check('лид: название и ИНН из подсказки сохранены вместе', r.data?.ok === true && r.data.lead.company === 'ООО "СМОУК ТРАНС"' && r.data.lead.inn === INN, JSON.stringify(r.data).slice(0, 300));
      r = await action('updateOrder', [order.id, { carrierName: co.name, carrierInn: co.inn }], { cookie: A.cookie, path: '/orders' });
      const carrier = (await db.query(`select name from "Carrier" where inn=$1`, [INN])).rows[0];
      check('заявка: перевозчик из подсказки сохранён и добавлен в справочник', r.data?.ok === true && r.data.order.carrierName === 'ООО "СМОУК ТРАНС"' && r.data.order.carrierInn === INN
        && carrier?.name === 'ООО "СМОУК ТРАНС"', JSON.stringify([r.data?.ok, carrier]));
    } finally {
      await new Promise((ok) => mock.close(ok));
    }
  }
}
