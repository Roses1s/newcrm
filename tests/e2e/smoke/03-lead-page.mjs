// Автотест, часть 03: Страница лида.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { BASE, action, check, db, login, page, stageOf } from '../lib.mjs';
import { ADMIN, m1, m2 } from './01-auth-users.mjs';

console.log('\n▶ Страница лида');
{
  const MGR1p = (await login('manager1@detroid.ru', 'manager123')).cookie;
  const MGR2p = (await login('manager2@detroid.ru', 'manager123')).cookie;
  // Лид manager1 с комментариями и заявками (из сида).
  const l = (await db.query(`select id, company, phone, "stageId", "assignedManagerId" from "Lead" where company='ООО «ТрансЛогистик»'`)).rows[0];
  const cm = (await db.query('select text from "Comment" where "leadId"=$1 order by "createdAt" limit 1', [l.id])).rows[0];
  let pl = await page('/leads/' + l.id, MGR1p);
  check('страница лида открывается', pl.status === 200, pl.status);
  check('слева — карточка «Клиент · Реквизиты и контакты»', pl.html.includes('>Клиент<') && pl.html.includes('Реквизиты и контакты') && pl.html.includes(l.phone));
  check('справа — чаттер с историей', pl.html.includes('Лог примечания') && pl.html.includes('Запишите внутреннюю запись') && pl.html.includes('data-chatter-tab') && (!cm || pl.html.includes(cm.text.slice(0, 20))));
  check('под информацией — заявки клиента', pl.html.includes('Заявки клиента') && pl.html.includes('Нижний Новгород'));
  check('кнопка «Назад» ведёт на доску', pl.html.includes('href="/leads"'));
  {
    const at = pl.html.indexOf('data-stage-strip');
    const tagStart = pl.html.lastIndexOf('<div', at);
    const tag = pl.html.slice(tagStart, pl.html.indexOf('>', at));
    check('полоса этапов без полосы прокрутки, этапы с data-stage-id (0.15.2)', /no-scrollbar/.test(tag) && /overflow-x-auto/.test(tag) && pl.html.includes('data-stage-id='), tag);
  }
  check('этапы — полосой (v0.11), текущий отмечен', pl.html.includes('data-stage-strip') && pl.html.includes('aria-label="Этап воронки"') && /aria-pressed="true"[^>]*title="Текущий этап: /.test(pl.html));
  pl = await page('/leads/' + l.id + '?from=clients', MGR1p);
  check('из «Клиентов» — «Назад» ведёт в «Клиенты»', pl.html.includes('href="/clients"'));
  pl = await page('/clients/' + l.id, MGR1p);
  check('старый адрес /clients/<id> перенаправляет на страницу лида',
    [307, 308].includes(pl.status) && pl.location?.includes('/leads/' + l.id), `${pl.status} ${pl.location}`);
  pl = await page('/leads/' + l.id, MGR2p);
  check('чужой лид не открывается', pl.html.includes('Нет доступа к карточке клиента') && !pl.html.includes(l.phone) && !pl.html.includes('Лог примечания'));

  let r2 = await action('addComment', [l.id, 'Созвонились, ждём заявку на январь'], { cookie: MGR1p, path: '/leads/' + l.id });
  check('комментарий в чаттер', r2.data?.ok === true && r2.data.item.kind === 'note' && r2.data.item.text === 'Созвонились, ждём заявку на январь', JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, 'чужой'], { cookie: MGR2p, path: '/leads/' + l.id });
  check('чужой менеджер не пишет в чаттер', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, 'x'.repeat(5001)], { cookie: MGR1p, path: '/leads/' + l.id });
  check('слишком длинный комментарий — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));

  const lpr = await stageOf(l.assignedManagerId, 'Вышел на ЛПР');
  const lastPos = Number((await db.query(`select count(*) from "Lead" where "stageId"=$1`, [lpr.id])).rows[0].count);
  r2 = await action('setLeadStage', [l.id, lpr.id], { cookie: MGR1p, path: '/leads/' + l.id });
  const after = (await db.query('select "stageId", position from "Lead" where id=$1', [l.id])).rows[0];
  check('смена этапа со страницы лида (в конец колонки)', r2.data?.ok === true && after.stageId === lpr.id && after.position === lastPos,
    JSON.stringify({ r: r2.data, after, lastPos }));
  const ev = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
  check('смена этапа записана в историю', ev?.changes?.[0]?.field === 'Этап' && ev.changes[0].to === 'Вышел на ЛПР', JSON.stringify(ev));
  r2 = await action('setLeadStage', [l.id, 'HACK'], { cookie: MGR1p, path: '/leads/' + l.id });
  check('неизвестный этап — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('setLeadStage', [l.id, lpr.id], { cookie: MGR2p, path: '/leads/' + l.id });
  check('чужой менеджер не меняет этап', r2.data?.ok === false, JSON.stringify(r2.data));
  const foreignStage = (await db.query(`select s.id from "Stage" s join "User" u on u.id=s."ownerId" where u.email='manager2@detroid.ru' limit 1`)).rows[0];
  r2 = await action('setLeadStage', [l.id, foreignStage.id], { cookie: MGR1p, path: '/leads/' + l.id });
  check('этап другого менеджера — ошибка', r2.data?.ok === false && r2.data.error === 'Некорректный этап', JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('на странице новый комментарий', pl.html.includes('Созвонились, ждём заявку на январь'));
  await action('setLeadStage', [l.id, l.stageId], { cookie: MGR1p, path: '/leads/' + l.id });

  console.log('\n▶ Чаттер: история изменений и файлы');
  const full = (await db.query('select * from "Lead" where id=$1', [l.id])).rows[0];
  // Редактирование по месту: передаётся только изменённое поле.
  const evBefore = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count);
  r2 = await action('updateLead', [{ id: l.id, phone: '+7 999 111-22-33', nextCallDate: '2027-01-10' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('правка полей клиента сохранена, но в историю не пишется (0.12.2)', r2.data?.ok === true && r2.data.lead.nextCallDate === '2027-01-10'
    && r2.data.lead.phone === '+7 999 111-22-33'
    && Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count) === evBefore, JSON.stringify(r2.data?.lead?.phone));
  const evCount = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count);
  r2 = await action('updateLead', [{ id: l.id, phone: '+7 999 111-22-33' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('сохранение без изменений не пишет историю', r2.data?.ok === true && Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [l.id])).rows[0].count) === evCount);
  r2 = await action('updateLead', [{ id: l.id, contactName: 'Новый Контакт' }], { cookie: MGR1p, path: '/leads/' + l.id });
  const afterOne = (await db.query('select "contactName", phone, to_char("nextCallDate", \'YYYY-MM-DD\') d, company from "Lead" where id=$1', [l.id])).rows[0];
  check('изменение одного поля не трогает остальные', r2.data?.ok === true && afterOne.contactName === 'Новый Контакт'
    && afterOne.phone === '+7 999 111-22-33' && afterOne.d === '2027-01-10' && afterOne.company === full.company, JSON.stringify(afterOne));
  r2 = await action('updateLead', [{ id: l.id, company: '   ' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('пустая «Компания» — ошибка', r2.data?.ok === false && String(r2.data.error).includes('компании'), JSON.stringify(r2.data));
  r2 = await action('updateLead', [{ id: l.id, phone: '' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('пустой телефон — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('updateLead', [{ id: l.id, contactName: 'Чужой' }], { cookie: MGR2p, path: '/leads/' + l.id });
  check('чужой менеджер не редактирует лида', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('updateLead', [{ id: l.id, nextCallDate: '2027-02-30' }], { cookie: MGR1p, path: '/leads/' + l.id });
  check('некорректная дата звонка — ошибка', r2.data?.ok === false && String(r2.data.error).includes('Дата следующего звонка'), JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('«Дата следующего звонка» на странице лида', pl.html.includes('>Дата следующего звонка<') && !pl.html.includes('>Дата звонка<') && /type="date"[^>]*value="2027-01-10"/.test(pl.html));
  {
    const f0 = pl.html.indexOf('lead-chatter-feed');
    const feedHtml = pl.html.slice(f0, pl.html.indexOf('<script', f0));
    check('правки полей клиента в чаттере не видны (0.12.2)', pl.html.includes('data-kind="event"') && !feedHtml.includes('(Телефон)') && !feedHtml.includes('+7 999 111-22-33'));
  }
  check('разделитель по дням', /\d{1,2} [а-я]+ \d{4} г\./.test(pl.html));
  {
    const i0 = pl.html.indexOf('data-lead-info');
    const info = i0 >= 0 ? pl.html.slice(i0, pl.html.indexOf('Заявки клиента', i0)) : '';
    const rows = [...info.matchAll(/data-row="([^"]+)"/g)].map((m) => m[1]);
    check('карточка «Клиент»: строки по порядку, как в макете (0.12.1)',
      rows.join('|') === 'Компания|ИНН|Контакт|Телефон|E-mail|Приоритет|Теги|Продавец|Оператор ЭДО|Бухгалтер|Дата следующего звонка', rows.join('|'));
    {
      const acts = pl.html.slice(pl.html.indexOf('data-lead-actions'), pl.html.indexOf('data-lead-menu'));
      check('в шапке «Позвонить» убрана, вместо неё «Письмо» (0.12.3)', !acts.includes('Позвонить') && !acts.includes('href="tel:') && acts.includes('data-mail') && acts.includes('Письмо'), acts.length);
    }
    check('в блоке нет Тип груза / Сумма / Маршрут / Бюджет / Создан / Изменён',
      info.length > 0 && !['Тип груза', 'Сумма сделки', 'Маршрут', 'Бюджет', '>Создан<', 'Изменён', 'Компания / ФИО'].some((x) => info.includes(x)));
    check('поля карточки — сразу поля ввода (0.12.1)', /<input[^>]*aria-label="Компания"[^>]*value="/.test(info) && /<input[^>]*aria-label="Телефон"/.test(info)
      && /<select[^>]*aria-label="Оператор ЭДО"/.test(info) && /<input[^>]*aria-label="Бухгалтер"/.test(info));
    check('реквизиты из сида на странице', /aria-label="ИНН"[^>]*value="7701234567"/.test(info) && info.includes('value="info@translogistic.ru"')
      && info.includes('value="Смирнова О. П."') && /<option value="kontur" selected="">Контур.Диадок/.test(info), info.match(/aria-label="ИНН"[^>]*/)?.[0]);
    {
      const sel = info.match(/<select[^>]*aria-label="Продавец"[^]*?<\/select>/)?.[0] ?? '';
      check('у менеджера «Продавец» — выпадающий список всех менеджеров (0.12.2)', sel.includes('Петров') || (sel.match(/<option/g) || []).length >= 2, sel.slice(0, 200));
    }
    check('«Ответственный» убран из шапки', !pl.html.includes('Ответственный: '));
    check('звёзды приоритета — в карточке «Клиент»', info.includes('data-lead-priority') && info.includes('aria-label="Приоритет: Высокий приоритет"'));
    check('кнопки «Изменить» (форма) больше нет', !pl.html.includes('>Изменить<'));
    {
      // 0.12.2: звёзды как в макете — залитые «★», без иконок lucide.
      const st = info.slice(info.indexOf('data-lead-priority'));
      const stars = st.slice(0, st.indexOf('</div>'));
      check('звёзды как в макете: «★», класс stars / is-on (0.12.2)', /class="stars[ "]/.test(stars) && (stars.match(/stars__star is-on/g) || []).length === 3
        && (stars.match(/★/g) || []).length === 3 && !stars.includes('lucide-star'), stars.slice(0, 300));
      // 0.12.2: «Заявки клиента» — только таблица.
      const ord = pl.html.slice(pl.html.indexOf('Заявки клиента'));
      check('«Заявки клиента»: без поиска, «Новая заявка» и фильтров статусов (0.12.2)', ord.length > 0 && !ord.includes('aria-label="Поиск заявок"')
        && !ord.includes('Новая заявка') && !ord.includes('>В работе<span') && !pl.html.includes('Поиск: №, клиент'), '');
      check('«Создать заявку» у полосы этапов осталась', pl.html.includes('Создать заявку'));
      // 0.12.2: корзина у каждой записи чаттера.
      const feedIds = (pl.html.match(/data-feed-id=/g) || []).length;
      const bins = (pl.html.match(/aria-label="Удалить запись"/g) || []).length;
      check('корзина у каждой записи чаттера (0.12.2)', feedIds > 0 && bins === feedIds, `${bins}/${feedIds}`);
    }
    {
      // 0.12.2: старые записи о правках полей клиента скрыты; в смешанной — видно только «Этап».
      await db.query(`insert into "LeadEvent"(id, "leadId", "authorId", changes, "createdAt") values
        ('zoldev1', $1, $2, '[{"field":"Телефон","from":"+7 000","to":"+7 111 СКРЫТО"}]', now()),
        ('zoldev2', $1, $2, '[{"field":"Приоритет","from":"★☆☆","to":"★★☆"},{"field":"Этап","from":"СтарыйЭтапX","to":"НовыйЭтапY"}]', now()),
        ('zoldev3', $1, $2, '[{"field":"Тип груза","from":"а","to":"ЛегасиСкрыто"}]', now())`, [l.id, l.assignedManagerId]);
      const ph = await page('/leads/' + l.id, MGR1p);
      check('старые правки полей клиента в ленте скрыты, в базе остались', !ph.html.includes('data-feed-id="zoldev1"') && !ph.html.includes('+7 111 СКРЫТО')
        && !ph.html.includes('data-feed-id="zoldev3"') && !ph.html.includes('ЛегасиСкрыто')
        && Number((await db.query(`select count(*) from "LeadEvent" where id in ('zoldev1','zoldev3')`)).rows[0].count) === 2);
      const mixed = ph.html.slice(ph.html.indexOf('data-feed-id="zoldev2"'), ph.html.indexOf('</article>', ph.html.indexOf('data-feed-id="zoldev2"')));
      check('смешанная запись: этап виден, приоритет скрыт', mixed.includes('НовыйЭтапY') && !mixed.includes('Приоритет'), mixed.slice(0, 200));
      await db.query(`delete from "LeadEvent" where id like 'zoldev%'`);
    }
  }
  // вернуть исходные данные
  await action('updateLead', [{ id: l.id, phone: full.phone, contactName: full.contactName, nextCallDate: null }], { cookie: MGR1p, path: '/leads/' + l.id });

  console.log('\n▶ Реквизиты лида (0.12.1)');
  {
    const P = { cookie: MGR1p, path: '/leads/' + l.id };
    const lastEv = async () => (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
    let q = await action('updateLead', [{ id: l.id, inn: '12345' }], P);
    check('ИНН не 10/12 цифр — ошибка', q.data?.ok === false && String(q.data.error).includes('ИНН'), JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: '77012345ab' }], P);
    check('ИНН с буквами — ошибка', q.data?.ok === false, JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: ' 7701 234 568 ' }], P);
    let ev = await lastEv();
    check('ИНН сохранён (пробелы убраны), в историю не пишется', q.data?.ok === true && q.data.lead.inn === '7701234568' && !q.data.warning
      && !(ev?.changes ?? []).some((c) => c.field === 'ИНН'), JSON.stringify({ d: q.data?.lead?.inn, ev }));
    q = await action('updateLead', [{ id: l.id, inn: '7812345678' }], P);
    check('дубль ИНН — нельзя (0.19.0): ошибка с названием и менеджером', q.data?.ok === false && String(q.data.error).includes('ИНН 7812345678 уже есть в CRM: «ООО «ФудМаркет»» — менеджер ')
      && String(q.data.error).endsWith('Второй лид с этим ИНН создать нельзя'), JSON.stringify(q.data));
    check('…ИНН в базе прежний', (await db.query('select inn from "Lead" where id=$1', [l.id])).rows[0]?.inn === '7701234568');
    q = await action('updateLead', [{ id: l.id, email: 'не почта' }], P);
    check('некорректный e-mail — ошибка', q.data?.ok === false && String(q.data.error).includes('e-mail'), JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, email: ' Boss@TransLogistic.RU ' }], P);
    check('e-mail сохранён в нижнем регистре', q.data?.ok === true && q.data.lead.email === 'boss@translogistic.ru', JSON.stringify(q.data?.lead?.email));
    q = await action('updateLead', [{ id: l.id, edoOperator: 'hack' }], P);
    check('неизвестный оператор ЭДО — ошибка', q.data?.ok === false, JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, edoOperator: 'sbis' }], P);
    ev = await lastEv();
    check('оператор ЭДО сохранён, в историю не пишется', q.data?.ok === true && q.data.lead.edoOperator === 'sbis' && !(ev?.changes ?? []).some((c) => c.field === 'Оператор ЭДО'), JSON.stringify(ev));
    q = await action('updateLead', [{ id: l.id, accountant: '  Иванова   А. А. ' }], P);
    check('бухгалтер сохранён (лишние пробелы убраны)', q.data?.ok === true && q.data.lead.accountant === 'Иванова А. А.', JSON.stringify(q.data?.lead?.accountant));
    q = await action('updateLead', [{ id: l.id, accountant: 'x'.repeat(121) }], P);
    check('слишком длинный бухгалтер — ошибка', q.data?.ok === false, JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: '', email: null, edoOperator: '', accountant: '' }], P);
    check('реквизиты можно очистить', q.data?.ok === true && q.data.lead.inn === null && q.data.lead.email === null && q.data.lead.edoOperator === null && q.data.lead.accountant === null, JSON.stringify(q.data?.lead));
    q = await action('updateLead', [{ id: l.id, inn: '7701234567' }], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не меняет реквизиты', q.data?.ok === false, JSON.stringify(q.data));
    const pa = await page('/leads/' + l.id, ADMIN);
    check('у админа «Продавец» — выпадающий список', /<select[^>]*aria-label="Продавец"/.test(pa.html));
    await action('updateLead', [{ id: l.id, inn: '7701234567', email: 'info@translogistic.ru', edoOperator: 'kontur', accountant: 'Смирнова О. П.' }], P);
    const pb = await page('/leads/' + l.id, MGR1p);
    check('подсказки «Бухгалтер» — из лидов менеджера', /<datalist id="lead-accountant-list"><option value="Смирнова О. П."/.test(pb.html) && !pb.html.includes('Козлова Е. В.'));
  }

  console.log('\n▶ Пересечения карточек (0.19.0)');
  {
    const P = { cookie: MGR1p, path: '/leads/' + l.id };
    const food = (await db.query(`select l.id, l.phone, u.name as mgr, u.id as "mgrId", s.name as stage from "Lead" l join "User" u on u.id=l."assignedManagerId" join "Stage" s on s.id=l."stageId" where l.inn='7812345678'`)).rows;
    const me = (await db.query(`select l.phone, l."contactName", u.name as mgr, u.id as "mgrId" from "Lead" l join "User" u on u.id=l."assignedManagerId" where l.id=$1`, [l.id])).rows[0];
    check('в сиде ИНН ФудМаркета один, ТрансЛогистик — у manager1', food.length === 1 && me?.mgr && me.phone, JSON.stringify({ food, me }));
    const f = food[0];
    let q = await action('updateLead', [{ id: l.id, inn: '7812345678' }], { cookie: ADMIN, path: '/leads/' + l.id });
    check('дубль ИНН нельзя и Admin', q.data?.ok === false && String(q.data.error).includes('«ООО «ФудМаркет»»'), JSON.stringify(q.data));
    q = await action('updateLead', [{ id: l.id, inn: '7701234567', contactName: 'Пересечение' }], P);
    check('свой ИНН (без изменения) и другие поля сохраняются', q.data?.ok === true && q.data.lead.inn === '7701234567' && q.data.lead.contactName === 'Пересечение', JSON.stringify(q.data));
    q = await action('createLead', [{ company: 'ООО «Дубль»', phone: '+7 900 000-11-22', inn: ' 7701 234 567 ' }], { cookie: MGR1p });
    check('создать лида с занятым ИНН нельзя (свой лид)', q.data?.ok === false && String(q.data.error).includes('«ООО «ТрансЛогистик»»'), JSON.stringify(q.data));
    q = await action('createLead', [{ company: 'ООО «Дубль»', phone: '+7 900 000-11-22', inn: '7812345678', assignedManagerId: me.mgrId }], { cookie: ADMIN });
    check('создать лида с занятым ИНН нельзя и Admin', q.data?.ok === false && String(q.data.error).includes('«ООО «ФудМаркет»»'), JSON.stringify(q.data));
    check('…лид «ООО «Дубль»» не создан', (await db.query(`select count(*)::int as n from "Lead" where company='ООО «Дубль»'`)).rows[0].n === 0);

    const ov = async (input, exceptId, cookie = MGR1p) => (await action('checkLeadOverlap', [input, exceptId ?? null], { cookie, path: '/leads' })).data;
    let o = await ov({ inn: '7812345678' });
    const fo = o?.overlaps?.[0];
    check('проверка ИНН: компания, менеджер, этап (как в «Клиентах»)', o?.ok === true && o.overlaps.length === 1 && fo.field === 'inn' && fo.leadId === f.id && fo.company === 'ООО «ФудМаркет»'
      && fo.managerName === f.mgr && fo.stageName === f.stage && fo.own === (f.mgrId === me.mgrId), JSON.stringify(o));
    check('…лишнего не отдаёт (ни телефона, ни e-mail)', fo && Object.keys(fo).sort().join(',') === 'canOpen,company,field,lastOrderAt,leadId,managerName,own,refusalReason,stageName' && fo.refusalReason === null, JSON.stringify(fo));
    o = await ov({ inn: '7701234567' });
    check('свой лид: own и «Открыть»', o?.overlaps?.length === 1 && o.overlaps[0].own === true && o.overlaps[0].canOpen === true && o.overlaps[0].leadId === l.id, JSON.stringify(o));
    o = await ov({ inn: '7701234567' }, null, MGR2p);
    check('чужой лид: менеджер виден, открыть нельзя', o?.overlaps?.length === 1 && o.overlaps[0].own === false && o.overlaps[0].canOpen === false && o.overlaps[0].managerName === me.mgr, JSON.stringify(o));
    o = await ov({ inn: '7701234567' }, null, ADMIN);
    check('Admin может открыть любой', o?.overlaps?.[0]?.canOpen === true && o.overlaps[0].own === false, JSON.stringify(o));
    o = await ov({ inn: '7701234567' }, l.id);
    check('на странице лида сам лид не считается', o?.ok === true && o.overlaps.length === 0, JSON.stringify(o));
    o = await ov({ inn: '77012' });
    check('неполный ИНН не проверяется', o?.ok === true && o.overlaps.length === 0, JSON.stringify(o));
    const last10 = me.phone.replace(/\D/g, '').slice(-10);
    o = await ov({ phone: `8 (${last10.slice(0, 3)}) ${last10.slice(3)}` });
    check('телефон — по последним 10 цифрам (8… = +7…)', o?.overlaps?.some((x) => x.field === 'phone' && x.leadId === l.id), JSON.stringify(o));
    o = await ov({ email: ' INFO@TransLogistic.RU ' });
    check('e-mail — без регистра', o?.overlaps?.length === 1 && o.overlaps[0].field === 'email' && o.overlaps[0].leadId === l.id, JSON.stringify(o));
    o = await ov({ inn: '7812345678', phone: f.phone, email: 'zakaz@foodmarket.ru' });
    check('три совпадения — три строки', ['inn', 'phone', 'email'].every((k) => o?.overlaps?.some((x) => x.field === k && x.leadId === f.id)), JSON.stringify(o));
    o = (await action('checkLeadOverlap', [{ inn: '7812345678' }, null], { path: '/leads' })).data;
    check('без входа — ничего', !o?.ok && !o?.overlaps, JSON.stringify(o));

    q = await action('createLead', [{ company: 'ООО «Тот же номер»', phone: me.phone, email: 'INFO@translogistic.ru' }], { cookie: MGR2p });
    check('телефон и e-mail совпали — только предупреждение, лид создан', q.data?.ok === true && q.data.lead.email === 'info@translogistic.ru', JSON.stringify(q.data));
    const twin = q.data?.lead?.id;
    if (twin) {
      // Дубли ИНН, заведённые до 0.19.0, правке других полей не мешают.
      await db.query(`update "Lead" set inn='7812345678' where id=$1`, [twin]);
      q = await action('updateLead', [{ id: twin, contactName: 'Старый дубль', inn: '7812345678' }], { cookie: MGR2p, path: '/leads/' + twin });
      check('старый дубль ИНН: остальные поля сохраняются', q.data?.ok === true && q.data.lead.contactName === 'Старый дубль', JSON.stringify(q.data));
      q = await action('updateLead', [{ id: twin, inn: '7701234567' }], { cookie: MGR2p, path: '/leads/' + twin });
      check('…а сменить на другой занятый ИНН нельзя', q.data?.ok === false && String(q.data.error).includes('«ООО «ТрансЛогистик»»'), JSON.stringify(q.data));
      await action('deleteLead', [twin], { cookie: ADMIN });
    }
    await action('updateLead', [{ id: l.id, contactName: me.contactName ?? null }], P);
  }

  console.log('\n▶ Раскладка страницы лида (0.12.1)');
  {
    const pc = await page('/leads/' + l.id, MGR1p);
    const iL = pc.html.indexOf('class="lead-layout"'), iM = pc.html.indexOf('lead-main'), iS = pc.html.indexOf('lead-stagebar'), iC = pc.html.search(/lead-chatter["\s]/);
    check('две колонки: слева этапы и карточка, справа чаттер', pc.html.includes('lead-page') && iL > 0 && iL < iM && iM < iS && iS < pc.html.indexOf('data-lead-card') && pc.html.indexOf('data-lead-card') < iC, JSON.stringify({ iL, iM, iS, iC }));
    check('кнопка «Лог» — внутри поля записи', /data-chatter-send[^>]*>[^]*?Лог<\/button>/.test(pc.html) && pc.html.indexOf('data-chatter-send') < pc.html.indexOf('lead-chatter-feed'));
    const css = (await Promise.all([...pc.html.matchAll(/href="(\/_next\/static\/css\/[^"]+)"/g)].map(async (m) => (await fetch(BASE + m[1])).text()))).join('');
    check('CSS: колонки со своей прокруткой, чаттер отделён линией', /\.lead-main\{[^}]*overflow-y:auto/.test(css) && /\.lead-page \.lead-chatter\{[^}]*border-width:0 0 0 1px/.test(css)
      && /min-height:640px/.test(css), css.length);
  }

  console.log('\n▶ Шапка страницы лида (0.12)');
  {
    pl = await page('/leads/' + l.id, MGR1p);
    const sub = pl.html.slice(pl.html.indexOf('data-lead-subtitle'), pl.html.indexOf('data-lead-actions'));
    const subEl = sub.slice(0, sub.indexOf('</div>'));
    const subText = subEl.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '').replace(/^[^>]*>/, '');
    check('под названием — только ИНН моноширинным (0.12.2)', /^ИНН \d{10,12}$/.test(subText) && /class="[^"]*font-mono[^"]*"[^>]*data-lead-subtitle/.test(pl.html)
      && !subEl.includes('+7') && !subEl.includes('Новый Контакт'), subText.slice(0, 120));
    {
      // 0.12.3: «Письмо» — Яндекс Почта с адресом клиента; без e-mail — неактивна.
      const em = (await db.query('select email from "Lead" where id=$1', [l.id])).rows[0].email;
      const a = pl.html.match(/<a[^>]*data-mail[^>]*>/)?.[0] ?? '';
      check('«Письмо» открывает Яндекс Почту с e-mail клиента в новой вкладке', !!em && a.includes(`href="https://mail.yandex.ru/compose?to=${encodeURIComponent(em)}"`)
        && a.includes('target="_blank"') && a.includes('noopener'), a);
      const noMail = (await db.query('select id from "Lead" where "assignedManagerId"=$1 and email is null limit 1', [l.assignedManagerId])).rows[0];
      const pn = await page('/leads/' + noMail.id, MGR1p);
      const b = pn.html.match(/<button[^>]*data-mail[^>]*>/)?.[0] ?? '';
      check('без e-mail «Письмо» неактивна с подсказкой', b.includes('disabled') && b.includes('Укажите E-mail клиента') && !pn.html.includes('mail.yandex.ru'), b);
      // 0.12.3: строки раздела («Продажи › Лиды») в шапке нет — ни на одной странице.
      let crumbs = 0;
      for (const path of ['/leads', '/leads/' + l.id, '/orders', '/clients', '/profile']) {
        const h = (await page(path, MGR1p)).html;
        const head = h.slice(h.indexOf('<header'), h.indexOf('</header>'));
        if (head.includes('Продажи') || head.includes('Аккаунт') || /font-semibold">(Лиды|Заявки|Клиенты|Профиль)</.test(head)) crumbs++;
      }
      check('в шапке нет «Продажи › Лиды» (0.12.3)', crumbs === 0, crumbs);
    }
    check('«Сохранено» не висит без сохранения (0.14.2)', !pl.html.includes('data-save-state') && !pl.html.replace(/<script[\s\S]*?<\/script>/g, '').includes('Сохранено'));
    check('меню «⋯» вместо кнопки «Удалить»', pl.html.includes('data-lead-menu') && pl.html.includes('aria-label="Действия"') && !/<button[^>]*>(<svg[^]*?<\/svg>)?Удалить<\/button>/.test(pl.html));
    check('«Создать заявку» у полосы этапов', pl.html.indexOf('data-create-order') > 0 && pl.html.indexOf('data-create-order') < pl.html.indexOf('data-stage-strip'));
    // Пейджер: вся доска менеджера, колонки по порядку этапов, внутри — по позиции.
    const board = (await db.query(`select l.id from "Lead" l join "Stage" s on s.id=l."stageId" where l."assignedManagerId"=$1 order by s.position, l.position, l.id`, [l.assignedManagerId])).rows.map((x) => x.id);
    const idx = board.indexOf(l.id);
    check(`пейджер «${idx + 1} из ${board.length}»`, pl.html.includes('data-lead-pager') && pl.html.includes(`${idx + 1}<!-- --> из <!-- -->${board.length}`), idx);
    const prevOk = idx > 0 ? pl.html.includes(`href="/leads/${board[idx - 1]}" `) || pl.html.includes(`href="/leads/${board[idx - 1]}"`) : !pl.html.includes('data-pager="prev"');
    const nextOk = idx < board.length - 1 ? pl.html.includes(`href="/leads/${board[idx + 1]}"`) : !pl.html.includes('data-pager="next"');
    check('пейджер: ссылки на соседние лиды доски', prevOk && nextOk, JSON.stringify({ idx, n: board.length }));
    const last = await page('/leads/' + board[board.length - 1] + '?from=clients', MGR1p);
    check('на последнем лиде «›» неактивна, ссылки сохраняют ?from', !last.html.includes('data-pager="next"') && last.html.includes(`href="/leads/${board[board.length - 2]}?from=clients"`));
  }

  console.log('\n▶ Теги лидов (0.12)');
  {
    const tagOf = async (owner, name) => (await db.query('select id, name, color, "ownerId" from "Tag" where "ownerId"=$1 and name=$2', [owner, name])).rows[0];
    const tagsOfLead = async (id) => (await db.query('select t.name, t."ownerId" from "LeadTag" lt join "Tag" t on t.id=lt."tagId" where lt."leadId"=$1 order by lt."createdAt", t.name', [id])).rows;
    const lastEvent = async (id) => (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [id])).rows[0];
    const evCnt = async (id) => Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [id])).rows[0].count);
    check('сид: у каждого менеджера свои 5 тегов', Number((await db.query('select count(*) from "Tag" where "ownerId"=$1', [l.assignedManagerId])).rows[0].count) === 5
      && Number((await db.query(`select count(*) from "Tag" t join "User" u on u.id=t."ownerId" where u.email='manager2@detroid.ru'`)).rows[0].count) === 5);
    const bp = await page('/leads', MGR1p);
    check('на карточке доски — теги вместо пилюли ответственного', bp.html.includes('data-card-tags') && bp.html.includes('data-tag="Постоянный"') && bp.html.includes('data-tag="Опт"')
      && !bp.html.includes('bg-primary-soft px-2 text-[0.6875rem] font-semibold text-primary-ink'));
    pl = await page('/leads/' + l.id, MGR1p);
    check('теги на странице лида', pl.html.includes('data-tags-field') && pl.html.includes('data-tag="Постоянный"') && pl.html.includes('Убрать тег «Опт»'));

    const urgent = await tagOf(l.assignedManagerId, 'Срочно');
    let n0 = await evCnt(l.id);
    let t = await action('toggleLeadTag', [l.id, urgent.id, true], { cookie: MGR1p, path: '/leads/' + l.id });
    check('поставить тег', t.data?.ok === true && t.data.tags.map((x) => x.name).join() === 'Постоянный,Опт,Срочно', JSON.stringify(t.data));
    let ev = await lastEvent(l.id);
    check('тег в историю не пишется (0.12.2)', (await evCnt(l.id)) === n0 && !(ev?.changes ?? []).some((c) => c.field === 'Теги'), JSON.stringify(ev));
    n0 = await evCnt(l.id);
    t = await action('toggleLeadTag', [l.id, urgent.id, true], { cookie: MGR1p, path: '/leads/' + l.id });
    check('повторно — без дубля и без записи', t.data?.ok === true && t.data.tags.length === 3 && (await evCnt(l.id)) === n0, JSON.stringify(t.data));
    t = await action('toggleLeadTag', [l.id, urgent.id, false], { cookie: MGR1p, path: '/leads/' + l.id });
    check('снять тег', t.data?.ok === true && t.data.tags.map((x) => x.name).join() === 'Постоянный,Опт', JSON.stringify(t.data));
    const foreignTag = (await db.query(`select t.id from "Tag" t join "User" u on u.id=t."ownerId" where u.email='manager2@detroid.ru' limit 1`)).rows[0];
    t = await action('toggleLeadTag', [l.id, foreignTag.id, true], { cookie: MGR1p, path: '/leads/' + l.id });
    check('тег другого менеджера поставить нельзя', t.data?.ok === false, JSON.stringify(t.data));
    t = await action('toggleLeadTag', [l.id, urgent.id, true], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не меняет теги', t.data?.ok === false && (await tagsOfLead(l.id)).length === 2, JSON.stringify(t.data));

    t = await action('createLeadTag', [{ leadId: l.id, name: '  Новый   тег ', color: 'teal' }], { cookie: MGR1p, path: '/leads/' + l.id });
    const created = await tagOf(l.assignedManagerId, 'Новый тег');
    check('создать тег (в набор менеджера и сразу на лид)', t.data?.ok === true && t.data.tag.name === 'Новый тег' && created?.color === 'teal'
      && t.data.tags.some((x) => x.name === 'Новый тег'), JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'новый ТЕГ' }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('дубль названия (без учёта регистра) — ошибка', t.data?.ok === false && String(t.data.error).includes('уже есть'), JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: '   ' }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('пустое название — ошибка', t.data?.ok === false, JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'x'.repeat(31) }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('длинное название — ошибка', t.data?.ok === false, JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'Чужой тег' }], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не создаёт тег на лиде', t.data?.ok === false && !(await tagOf(l.assignedManagerId, 'Чужой тег')), JSON.stringify(t.data));
    t = await action('createLeadTag', [{ leadId: l.id, name: 'От админа', color: 'HACK' }], { cookie: ADMIN, path: '/leads/' + l.id });
    const byAdmin = await tagOf(l.assignedManagerId, 'От админа');
    check('тег от админа — в наборе менеджера лида, неизвестный цвет → серый', t.data?.ok === true && byAdmin?.color === 'slate', JSON.stringify(t.data));

    t = await action('deleteTag', [byAdmin.id], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не удаляет тег', t.data?.ok === false && !!(await tagOf(l.assignedManagerId, 'От админа')), JSON.stringify(t.data));
    t = await action('deleteTag', [byAdmin.id], { cookie: MGR1p, path: '/leads/' + l.id });
    check('удалить тег из набора — снимается с лида', t.data?.ok === true && !(await tagOf(l.assignedManagerId, 'От админа'))
      && !(await tagsOfLead(l.id)).some((x) => x.name === 'От админа'), JSON.stringify(t.data));

    // Передача лида: теги переходят в набор нового менеджера.
    const before = (await tagsOfLead(l.id)).map((x) => x.name);
    t = await action('updateLead', [{ id: l.id, assignedManagerId: m2 }], { cookie: ADMIN, path: '/leads/' + l.id });
    const moved = await tagsOfLead(l.id);
    const m2Const = await tagOf(m2, 'Постоянный');
    const m2New = await tagOf(m2, 'Новый тег');
    check('передача лида: теги в наборе нового менеджера', t.data?.ok === true && moved.length === before.length && moved.every((x) => x.ownerId === m2)
      && moved.map((x) => x.name).sort().join() === before.slice().sort().join(), JSON.stringify({ before, moved }));
    check('передача: тег с тем же названием взят у нового, недостающий создан с тем же цветом', !!m2Const && m2New?.color === 'teal'
      && Number((await db.query('select count(*) from "Tag" where "ownerId"=$1 and name=$2', [m2, 'Постоянный'])).rows[0].count) === 1);
    check('теги на карточке после передачи (DTO)', t.data?.lead?.tags?.length === before.length && t.data.lead.tags.every((x) => moved.some((y) => y.name === x.name)), JSON.stringify(t.data?.lead?.tags));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: l.assignedManagerId }], { cookie: ADMIN, path: '/leads/' + l.id });
    const back = await tagsOfLead(l.id);
    check('обратная передача — теги снова из набора первого менеджера', t.data?.ok === true && back.every((x) => x.ownerId === l.assignedManagerId) && back.length === before.length, JSON.stringify(back));

    // 0.12.2: менеджер сам передаёт свой лид другому менеджеру.
    console.log('\n▶ Передача лида менеджером (0.12.2)');
    const ownerOf = async () => (await db.query('select l."assignedManagerId" m, s."ownerId" so from "Lead" l join "Stage" s on s.id=l."stageId" where l.id=$1', [l.id])).rows[0];
    t = await action('updateLead', [{ id: l.id, assignedManagerId: m2 }], { cookie: MGR2p, path: '/leads/' + l.id });
    check('чужой менеджер не передаёт лид', t.data?.ok === false && (await ownerOf()).m === l.assignedManagerId, JSON.stringify(t.data));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: 'нет-такого' }], { cookie: MGR1p, path: '/leads/' + l.id });
    check('передача несуществующему менеджеру — ошибка', t.data?.ok === false && (await ownerOf()).m === l.assignedManagerId, JSON.stringify(t.data));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: m2 }], { cookie: MGR1p, path: '/leads/' + l.id });
    let own = await ownerOf();
    check('менеджер передаёт свой лид — этап и теги у нового', t.data?.ok === true && own.m === m2 && own.so === m2
      && (await tagsOfLead(l.id)).every((x) => x.ownerId === m2), JSON.stringify({ own, d: t.data?.ok, e: t.data?.error }));
    const evTr = await lastEvent(l.id);
    check('передача — запись «Ответственный» в истории', (evTr?.changes ?? []).some((c) => c.field === 'Ответственный'), JSON.stringify(evTr));
    let ptr = await page('/leads/' + l.id, MGR1p);
    check('после передачи бывший менеджер лид не открывает', !ptr.html.includes('data-lead-info'));
    ptr = await page('/leads/' + l.id, MGR2p);
    check('новый менеджер видит лид и запись о передаче', ptr.html.includes('data-lead-info') && ptr.html.slice(ptr.html.indexOf('lead-chatter-feed')).includes('Ответственный'));
    ptr = await page('/leads?transferred=' + encodeURIComponent(full.company) + '&to=' + encodeURIComponent('Петров'), MGR1p);
    check('доска: уведомление «Лид передан»', ptr.html.includes('data-transfer-notice') && ptr.html.includes('Лид передан'));
    t = await action('updateLead', [{ id: l.id, assignedManagerId: l.assignedManagerId }], { cookie: MGR2p, path: '/leads/' + l.id });
    own = await ownerOf();
    check('новый владелец передаёт лид обратно', t.data?.ok === true && own.m === l.assignedManagerId && own.so === l.assignedManagerId, JSON.stringify(t.data?.error));
    // вернуть как было: позицию и этап лида, лишние теги
    await db.query('delete from "Tag" where name=$1', ['Новый тег']);
    await action('setLeadStage', [l.id, full.stageId], { cookie: MGR1p, path: '/leads/' + l.id });
    await db.query('update "Lead" set position=$2 where id=$1', [l.id, full.position]);
    check('после очистки — исходные теги лида', (await tagsOfLead(l.id)).map((x) => x.name).sort().join() === 'Опт,Постоянный');
  }

  // Перетаскивание на доске в другую колонку → запись «Этап».
  const waiting = await stageOf(m1, 'Уехали, ждем заявку');
  const novyi = await stageOf(m1, 'Новый');
  const target = full.stageId === waiting.id ? novyi : waiting;
  const srcIds = (await db.query('select id from "Lead" where "stageId"=$1 and id<>$2 order by position', [full.stageId, l.id])).rows.map((x) => x.id);
  const dstIds = (await db.query('select id from "Lead" where "stageId"=$1 order by position', [target.id])).rows.map((x) => x.id);
  r2 = await action('reorderLeads', [[{ stageId: full.stageId, ids: srcIds }, { stageId: target.id, ids: [l.id, ...dstIds] }]], { cookie: MGR1p });
  const ev3 = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [l.id])).rows[0];
  const ev3count = Number((await db.query(`select count(*) from "LeadEvent" where "leadId" = any($1) and "createdAt" > now() - interval '5 seconds'`, [dstIds.length ? dstIds : ['-']])).rows[0].count);
  check('перетаскивание в другую колонку → запись «Этап»', r2.data?.ok === true && ev3?.changes?.[0]?.field === 'Этап' && ev3.changes[0].to === target.name, JSON.stringify(ev3));
  check('перестановка внутри колонки историю не пишет', ev3count === 0, ev3count);
  r2 = await action('reorderLeads', [[{ stageId: foreignStage.id, ids: [l.id] }]], { cookie: MGR1p });
  check('нельзя перетащить в этап другого менеджера', r2.data?.ok === false, JSON.stringify(r2.data));
  await action('reorderLeads', [[{ stageId: target.id, ids: dstIds }, { stageId: full.stageId, ids: [...srcIds.slice(0, full.position), l.id, ...srcIds.slice(full.position)] }]], { cookie: MGR1p });
  check('лид вернулся в исходный этап', (await db.query('select "stageId" from "Lead" where id=$1', [l.id])).rows[0].stageId === full.stageId);

  // Общая доска администратора: колонка = название этапа.
  const ADMd = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  const ag = (await db.query(`select id, "stageId", "assignedManagerId" from "Lead" where company='ЗАО «АгроТрейд»'`)).rows[0];
  const agPot = await stageOf(ag.assignedManagerId, 'Потенциальный');
  r2 = await action('reorderLeads', [[{ stageName: 'Потенциальный', ids: [ag.id] }]], { cookie: ADMd });
  check('админ на общей доске двигает по названию этапа', r2.data?.ok === true
    && (await db.query('select "stageId" from "Lead" where id=$1', [ag.id])).rows[0].stageId === agPot.id, JSON.stringify(r2.data));
  r2 = await action('reorderLeads', [[{ stageName: 'Нет такого', ids: [ag.id] }]], { cookie: ADMd });
  check('этапа с таким названием нет у менеджера — ошибка', r2.data?.ok === false && String(r2.data.error).includes('нет этапа'), JSON.stringify(r2.data));
  await action('setLeadStage', [ag.id, ag.stageId], { cookie: ADMd, path: '/leads/' + ag.id });

  check('новые записи «Создана заявка №N» не пишутся (0.15.2)', Number((await db.query(`select count(*) from "LeadEvent" where text like 'Создана заявка №%' and id <> 'legacy-created-lead'`)).rows[0].count) === 0);
  check('удаление заявки записано в историю', Number((await db.query(`select count(*) from "LeadEvent" where text like 'Удалена заявка №%'`)).rows[0].count) > 0);

  // Файлы
  const upload = async (cookie, name, type, body, leadId = l.id) => {
    const fd = new FormData();
    fd.append('file', new Blob([body], { type }), name);
    const res = await fetch(`${BASE}/api/leads/${leadId}/attachments`, { method: 'POST', body: fd, headers: { Cookie: cookie }, redirect: 'manual' });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  let up = await upload(MGR1p, 'Договор №5.txt', 'text/plain', 'Привет, файл');
  check('загрузка файла', up.status === 200 && up.data?.ok && up.data.attachment.fileName === 'Договор №5.txt' && up.data.attachment.size > 0, JSON.stringify(up));
  const att1 = up.data?.attachment?.id;
  let fr = await fetch(`${BASE}/api/attachments/${att1}`, { headers: { Cookie: MGR1p } });
  const ftext = await fr.text();
  check('скачивание файла владельцем', fr.status === 200 && ftext === 'Привет, файл' && (fr.headers.get('content-disposition') || '').includes("filename*=UTF-8''"), fr.status);
  check('файл не кэшируется браузером (no-store)', (fr.headers.get('cache-control') || '').includes('no-store'), fr.headers.get('cache-control'));
  fr = await fetch(`${BASE}/api/attachments/${att1}`, { headers: { Cookie: MGR2p } });
  check('чужой менеджер не скачивает файл', fr.status === 404, fr.status);
  up = await upload(MGR2p, 'x.txt', 'text/plain', 'x');
  check('чужой менеджер не загружает файл', up.status === 403, up.status);
  up = await upload(MGR1p, 'big.bin', 'application/octet-stream', new Uint8Array(10_000_001));
  check('файл больше 10 МБ — отказ', up.status === 413, up.status);
  up = await upload(MGR1p, 'evil.html', 'text/html', '<script>alert(1)</script>');
  fr = await fetch(`${BASE}/api/attachments/${up.data?.attachment?.id}`, { headers: { Cookie: MGR1p } });
  check('HTML отдаётся только как скачивание', fr.headers.get('content-type') === 'application/octet-stream'
    && (fr.headers.get('content-disposition') || '').startsWith('attachment') && fr.headers.get('x-content-type-options') === 'nosniff');
  fr = await fetch(`${BASE}/api/attachments/${up.data?.attachment?.id}`, { method: 'DELETE', headers: { Cookie: MGR1p } });
  check('неотправленный файл можно убрать', fr.status === 200 && Number((await db.query('select count(*) from "Attachment" where id=$1', [up.data?.attachment?.id])).rows[0].count) === 0, fr.status);
  const ADMf = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  const upA = await upload(ADMf, 'admin.txt', 'text/plain', 'a');
  r2 = await action('addComment', [l.id, 'с чужим файлом', [upA.data?.attachment?.id]], { cookie: MGR1p, path: '/leads/' + l.id });
  check('нельзя прикрепить чужой загруженный файл', r2.data?.ok === false, JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, '', [att1]], { cookie: MGR1p, path: '/leads/' + l.id });
  check('запись только с файлом', r2.data?.ok === true && r2.data.item.attachments.length === 1 && r2.data.item.attachments[0].id === att1, JSON.stringify(r2.data));
  r2 = await action('addComment', [l.id, 'ещё раз', [att1]], { cookie: MGR1p, path: '/leads/' + l.id });
  check('отправленный файл повторно не прикрепить', r2.data?.ok === false, JSON.stringify(r2.data));
  fr = await fetch(`${BASE}/api/attachments/${att1}`, { method: 'DELETE', headers: { Cookie: MGR1p } });
  check('файл из истории удалить нельзя', fr.status === 400, fr.status);
  r2 = await action('addComment', [l.id, '   ', []], { cookie: MGR1p, path: '/leads/' + l.id });
  check('пустая запись без файлов — ошибка', r2.data?.ok === false, JSON.stringify(r2.data));
  pl = await page('/leads/' + l.id, MGR1p);
  check('файл виден в чаттере', pl.html.includes('Договор №5.txt') && pl.html.includes('/api/attachments/' + att1));
  fr = await fetch(`${BASE}/api/attachments/${att1}`, { redirect: 'manual' });
  check('без входа файл недоступен', fr.status !== 200, fr.status);
}
