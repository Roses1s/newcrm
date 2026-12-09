// Автотест, часть 05: Отключение с передачей лидов, страницы, интерфейс, удаление менеджера (manager1 удаляется здесь — дальше только calls-a / calls-b).
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import { BASE, PKG_VERSION, action, check, db, login, page, stageOf, userId } from '../lib.mjs';
import { ADMIN, MGR2, MGR3, adminId, m1, m2, m3 } from './01-auth-users.mjs';

// Общие для блоков этой части переменные ответа и страницы.
let p, r;

console.log('\n▶ Отключение с передачей лидов');
const MGR1 = (await login('manager1@detroid.ru', 'manager123')).cookie;
const m1Leads = Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [m1])).rows[0].count);
const m2LeadsBefore = Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [m2])).rows[0].count);
const ordersOf = async (id) => Number((await db.query('select count(*) from "Order" o join "Lead" l on l.id=o."leadId" where l."assignedManagerId"=$1', [id])).rows[0].count);
const m1Orders = await ordersOf(m1);
const m2OrdersBefore = await ordersOf(m2);
r = await action('setUserActive', [{ id: adminId, active: false }], { cookie: ADMIN, path: '/users' });
check('нельзя отключить себя', r.data?.error === 'Нельзя отключить собственную учётную запись', JSON.stringify(r.data));
r = await action('setUserActive', [{ id: m1, active: false, transferToId: m1 }], { cookie: ADMIN, path: '/users' });
check('нельзя передать лиды самому отключаемому', r.data?.ok === false, JSON.stringify(r.data));
const m1LeadStages = (await db.query('select l.id, s.name from "Lead" l join "Stage" s on s.id=l."stageId" where l."assignedManagerId"=$1', [m1])).rows;
const tTransfer = (await db.query('select now() t')).rows[0].t;
r = await action('setUserActive', [{ id: m1, active: false, transferToId: m2 }], { cookie: ADMIN, path: '/users' });
check(`отключение + передача ${m1Leads} лидов`, r.data?.ok === true && r.data.transferred === m1Leads && r.data.user.isActive === false, JSON.stringify(r.data));
const m2LeadsAfter = Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [m2])).rows[0].count);
check('лиды в БД у нового менеджера', m2LeadsAfter === m2LeadsBefore + m1Leads, `${m2LeadsBefore} → ${m2LeadsAfter}`);
check(`передача лидов записана в историю (${m1Leads})`, Number((await db.query(`select count(*) from "LeadEvent" where changes::text like '%Ответственный%' and "createdAt" >= $1`, [tTransfer])).rows[0].count) === m1Leads);
{
  const now = (await db.query('select l.id, s.name, s."ownerId" from "Lead" l join "Stage" s on s.id=l."stageId" where l.id = any($1)', [m1LeadStages.map((x) => x.id)])).rows;
  check('при передаче этап подобран у нового менеджера (по названию)', now.length === m1LeadStages.length
    && now.every((x) => x.ownerId === m2 && x.name === m1LeadStages.find((y) => y.id === x.id).name), JSON.stringify(now));
}
check('при отключении теги лидов перешли в набор нового менеджера', Number((await db.query(`select count(*) from "LeadTag" lt join "Tag" t on t.id=lt."tagId" join "Lead" l on l.id=lt."leadId" where l."assignedManagerId"=$1 and t."ownerId"<>$1`, [m2])).rows[0].count) === 0
  && Number((await db.query(`select count(*) from "LeadTag" lt join "Lead" l on l.id=lt."leadId" where l.id = any($1)`, [m1LeadStages.map((x) => x.id)])).rows[0].count) > 0);
check(`заявки (${m1Orders}) перешли вместе с лидами`, m1Orders > 0 && (await ordersOf(m2)) === m2OrdersBefore + m1Orders && (await ordersOf(m1)) === 0);
p = await page('/leads', MGR1);
check('сессия отключённого завершена', p.status === 307, `${p.status} ${p.location}`);
const l1 = await login('manager1@detroid.ru', 'manager123');
check('отключённый не может войти', !l1.cookie && String(l1.data?.error).includes('отключена'), JSON.stringify(l1.data));

r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', assignedManagerId: m1 }], { cookie: ADMIN });
check('нельзя назначить лид отключённому', r.data?.error === 'Менеджер отключён — выберите другого', JSON.stringify(r.data));
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', inn: '12345', assignedManagerId: m3 }], { cookie: ADMIN });
check('создание лида: некорректный ИНН — ошибка (0.12.3)', r.data?.ok === false && String(r.data.error).includes('ИНН'), JSON.stringify(r.data));
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', email: 'не-почта', assignedManagerId: m3 }], { cookie: ADMIN });
check('создание лида: некорректный e-mail — ошибка (0.14.4)', r.data?.ok === false && r.data.error === 'Некорректный e-mail', JSON.stringify(r.data));
r = await action('createLead', [{ company: 'ООО «ИНН-Тест»', phone: '+7 900 000-00-01', inn: ' 7712 345 678 ', email: ' Logist@Test.RU ', contactName: 'Иван', assignedManagerId: m3 }], { cookie: ADMIN });
check('создание лида: e-mail сохранён (0.14.4)', r.data?.ok === true && r.data.lead.email === 'logist@test.ru', JSON.stringify(r.data?.lead?.email));
check('создание лида: 4 поля, ИНН сохранён, первый этап, приоритет 0 (0.12.3)', r.data?.ok === true && r.data.lead.inn === '7712345678' && r.data.lead.contactName === 'Иван'
  && r.data.lead.stage.name === 'Новый' && r.data.lead.priority === 0 && r.data.lead.nextCallDate === null, JSON.stringify(r.data));
if (r.data?.lead?.id) await action('deleteLead', [r.data.lead.id], { cookie: ADMIN });
r = await action('createLead', [{ company: 'ООО «Тест-Груз»', phone: '+7 900 000-00-00', priority: 2, assignedManagerId: m3 }], { cookie: ADMIN });
check('лид новому менеджеру (первый этап его воронки)', r.data?.ok === true && r.data.lead.assignedManager.id === m3 && r.data.lead.stage.name === 'Новый'
  && r.data.lead.priority === 2, JSON.stringify(r.data));
const newLeadId = r.data?.lead?.id;
check('новому менеджеру созданы 5 стандартных этапов (0.14.2)', JSON.stringify((await db.query('select name from "Stage" where "ownerId"=$1 order by position', [m3])).rows.map((x) => x.name))
  === JSON.stringify(['Новый', 'Перезвонить', 'Вышел на ЛПР', 'Потенциальный', 'Уехали, ждем заявку']));
const m3Callback = await stageOf(m3, 'Перезвонить');
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', assignedManagerId: m3, stageId: (await stageOf(m2, 'Новый')).id }], { cookie: ADMIN });
check('нельзя создать лида в этапе другого менеджера', r.data?.ok === false, JSON.stringify(r.data));
r = await action('createLead', [{ company: 'Тест', phone: '+7 900 000-00-00', assignedManagerId: m3, priority: 5 }], { cookie: ADMIN });
check('приоритет больше 3 — ошибка', r.data?.ok === false, JSON.stringify(r.data));
r = await action('updateLead', [{ id: newLeadId, assignedManagerId: m1 }], { cookie: ADMIN });
check('нельзя переназначить на отключённого', r.data?.error === 'Менеджер отключён — выберите другого', JSON.stringify(r.data));
r = await action('updateLead', [{ id: newLeadId, stageId: m3Callback.id }], { cookie: ADMIN });
check('редактирование лида (смена этапа)', r.data?.ok === true && r.data.lead.stage.id === m3Callback.id, JSON.stringify(r.data));

r = await action('reorderLeads', [[{ stageId: m3Callback.id, ids: [newLeadId] }]], { cookie: MGR2 });
check('менеджер не двигает чужие лиды', r.data?.ok === false, JSON.stringify(r.data));
r = await action('deleteLead', [newLeadId], { cookie: MGR2 });
check('менеджер не удаляет чужие лиды', r.data?.ok === false, JSON.stringify(r.data));
r = await action('deleteLead', [newLeadId], { cookie: MGR3 });
check('владелец удаляет свой лид', r.data?.ok === true, JSON.stringify(r.data));

r = await action('setUserActive', [{ id: m1, active: true }], { cookie: ADMIN, path: '/users' });
check('включение доступа', r.data?.ok === true && r.data.user.isActive === true, JSON.stringify(r.data));
check('включённый снова входит', !!(await login('manager1@detroid.ru', 'manager123')).cookie);

console.log('\n▶ Страницы');
p = await page('/leads?manager=' + m2, ADMIN);
check('фильтр по менеджеру + поиск на доске', p.status === 200 && p.html.includes('Поиск лидов'), p.status);
p = await page('/leads', ADMIN);
check('новый сотрудник доступен для поиска доски', p.html.includes('Пётр Новиков-Старший'));

console.log('\n▶ Интерфейс (этап 6)');
check('заголовок вкладки «CRM Детроид»', p.html.includes('<title>CRM Детроид</title>'));
check('поиск в шапке с подсказкой «Поиск»', p.html.includes('placeholder="Поиск"') && p.html.includes('aria-label="Поиск лидов"'));
check('нет фильтра «Сумма от–до»', !p.html.includes('Сумма сделки от') && !p.html.includes('Сумма, ₽'));
check('нет подзаголовка «Канбан-доска…»', !p.html.includes('Канбан-доска'));
check('нет выпадающего списка «Менеджер:» на доске', !p.html.includes('id="manager-filter"'));
check('на карточках и в колонках нет сумм', !p.html.includes('<!-- --> ₽'), (p.html.match(/.{40}<!-- --> ₽.{0,10}/) || [''])[0]);
check('написание «Детроид» (без «Детройд»)', !p.html.includes('Детройд') && p.html.includes('Детроид'));
check('меню узкое по умолчанию (0.14.3), кнопка «Развернуть меню»', p.html.includes('data-collapsed="true"') && p.html.includes('aria-label="Развернуть меню"') && !p.html.includes('Версия <!-- -->'));
p = await page('/leads', ADMIN + '; sidebar_state=open');
check(`развёрнутое меню берётся из cookie (без мигания) + версия ${PKG_VERSION} (как в package.json)`, p.html.includes('data-collapsed="false"') && p.html.includes(`Версия <!-- -->${PKG_VERSION}`));
check('страницы на всю ширину, колонки доски растягиваются (0.14.4)', !p.html.includes('max-w-[109rem]') && p.html.includes('min-w-[18.25rem] flex-1 basis-0'));
check('кнопка мобильного меню', p.html.includes('aria-label="Открыть меню"'));
p = await page('/leads', ADMIN + '; sidebar_state=open');
check('оформление v0.11: группы меню и профиль внизу меню', ['Продажи', 'Отчёты', 'Управление'].every((t) => p.html.includes(t)) && p.html.includes('aria-label="Меню профиля"'));
check('акцент по умолчанию — лаванда', p.html.includes('data-accent="lavender"'));
p = await page('/leads', ADMIN + '; crm-accent=emerald');
check('акцент берётся из cookie (без мигания)', p.html.includes('data-accent="emerald"'));
p = await page('/leads', ADMIN + '; crm-accent=evil"x');
check('неизвестный акцент → лаванда', p.html.includes('data-accent="lavender"') && !p.html.includes('evil'));
{
  // Компактный масштаб 0.11.1: корневой шрифт 90%, размеров в px в классах нет.
  const cssHref = (p.html.match(/href="(\/_next\/static\/css\/[^"]+\.css)"/) || [])[1];
  const css = cssHref ? await (await fetch(BASE + cssHref)).text() : '';
  check('компактный масштаб: html { font-size: 90% }', /html\{font-size:90%\}/.test(css.replace(/\s+/g, '')), cssHref);
  check('в разметке нет произвольных размеров в px (кроме 1px)', !/\[(?:[^\]"]*[^0-9.])?(?:[2-9]|\d{2,})(?:\.\d+)?px/.test(p.html.replace(/backdrop-blur-\[\d+px\]/g, '')));
}
const loginHtml = (await page('/login')).html;
check('на странице входа нет «логистическая компания»', !loginHtml.includes('логистическая компания') && !loginHtml.includes('Детройд'));
p = await page('/leads?manager=' + m3, ADMIN);
check('чип «Доска: ФИО» на доске менеджера', p.html.includes('Доска: ') && p.html.includes('Пётр Новиков-Старший') && p.html.includes('Вернуться ко всем менеджерам'));
p = await page('/orders', ADMIN);
check('в «Заявках» поиск в шапке ищет заявки (0.14)', p.status === 200 && p.html.includes('aria-label="Поиск заявок"') && !p.html.includes('aria-label="Поиск лидов"'));
p = await page('/leads?manager=nonexistent', ADMIN);
check('неизвестный менеджер в ссылке → все доски', p.status === 307 && p.location === '/leads', `${p.status} ${p.location}`);

console.log('\n▶ Удаление менеджера');
const nameOf = async (id) => (await db.query('select name from "User" where id=$1', [id])).rows[0]?.name;
const leadsOf = async (id) => Number((await db.query('select count(*) from "Lead" where "assignedManagerId"=$1', [id])).rows[0].count);
const m1Name = await nameOf(m1);
const m2Name = await nameOf(m2);
const m3Name = await nameOf(m3);
const MGR2d = (await login('manager2@detroid.ru', 'manager123')).cookie;
r = await action('deleteUser', [{ id: m1, confirmName: m1Name }], { cookie: MGR2d, path: '/users' });
check('менеджер не может удалять', r.data?.error === 'Доступно только администратору', JSON.stringify(r.data));
r = await action('deleteUser', [{ id: adminId, confirmName: await nameOf(adminId) }], { cookie: ADMIN, path: '/users' });
check('нельзя удалить себя', r.data?.error === 'Нельзя удалить собственную учётную запись', JSON.stringify(r.data));
r = await action('createUser', [{ name: 'Второй Админ', email: 'admin2@detroid.ru', password: 'Admin2Pass', role: 'ADMIN' }], { cookie: ADMIN, path: '/users' });
r = await action('deleteUser', [{ id: r.data?.user?.id, confirmName: 'Второй Админ' }], { cookie: ADMIN, path: '/users' });
check('администратора удалить нельзя', r.data?.ok === false && String(r.data.error).includes('только менеджера'), JSON.stringify(r.data));
r = await action('deleteUser', [{ id: m1, confirmName: 'кто-то другой' }], { cookie: ADMIN, path: '/users' });
check('без подтверждения имени не удаляется', r.data?.ok === false && String(r.data.error).includes('имя'), JSON.stringify(r.data));
const m2LeadsNow = await leadsOf(m2);
r = await action('deleteUser', [{ id: m2, confirmName: m2Name }], { cookie: ADMIN, path: '/users' });
check('менеджера с лидами без передачи не удалить', m2LeadsNow > 0 && r.data?.ok === false && String(r.data.error).includes('лиды'), JSON.stringify(r.data));
r = await action('deleteUser', [{ id: m2, confirmName: m2Name, transferToId: m2 }], { cookie: ADMIN, path: '/users' });
check('нельзя передать лиды самому удаляемому', r.data?.ok === false, JSON.stringify(r.data));
r = await action('deleteUser', [{ id: m2, confirmName: m2Name, transferToId: adminId }], { cookie: ADMIN, path: '/users' });
check('лиды можно передать только менеджеру', r.data?.ok === false && String(r.data.error).includes('активному менеджеру'), JSON.stringify(r.data));

// manager1 — без лидов (передал при отключении), но автор комментариев и заявок.
const m1Comments = Number((await db.query('select count(*) from "Comment" where "authorId"=$1', [m1])).rows[0].count);
const m1CreatedOrders = Number((await db.query('select count(*) from "Order" where "createdById"=$1', [m1])).rows[0].count);
const commentLead = (await db.query('select "leadId" from "Comment" where "authorId"=$1 limit 1', [m1])).rows[0]?.leadId;
r = await action('deleteUser', [{ id: m1, confirmName: '  ' + m1Name.toUpperCase() + ' ' }], { cookie: ADMIN, path: '/users' });
check('удаление менеджера без лидов', r.data?.ok === true && r.data.transferred === 0, JSON.stringify(r.data));
check('пользователь удалён из БД', !(await userId('manager1@detroid.ru')));
const keptComments = Number((await db.query('select count(*) from "Comment" where "authorId" is null and "authorName"=$1', [m1Name])).rows[0].count);
check(`комментарии (${m1Comments}) сохранились с именем автора`, m1Comments > 0 && keptComments === m1Comments, `${m1Comments} → ${keptComments}`);
const keptOrders = Number((await db.query('select count(*) from "Order" where "createdById" is null and "createdByName"=$1', [m1Name])).rows[0].count);
check(`заявки (${m1CreatedOrders}) сохранились с именем автора`, m1CreatedOrders > 0 && keptOrders === m1CreatedOrders, `${m1CreatedOrders} → ${keptOrders}`);
check('записи истории удалённого сохранили имя', Number((await db.query('select count(*) from "LeadEvent" where "authorId" is null and "authorName"=$1', [m1Name])).rows[0].count) > 0);
p = await page('/leads/' + commentLead, ADMIN);
check('в чате лида — «Имя (удалён)»', p.status === 200 && p.html.includes(m1Name + ' (удалён)'), p.status);
p = await page('/orders', ADMIN);
check('«Заявки» открываются после удаления автора', p.status === 200, p.status);
check('удалённый не может войти', !(await login('manager1@detroid.ru', 'manager123')).cookie);

const m3LeadsBefore = await leadsOf(m3);
const m2OrdersNow = await ordersOf(m2);
r = await action('deleteUser', [{ id: m2, confirmName: m2Name, transferToId: m3 }], { cookie: ADMIN, path: '/users' });
check(`удаление + передача ${m2LeadsNow} лидов`, r.data?.ok === true && r.data.transferred === m2LeadsNow, JSON.stringify(r.data));
check('лиды и заявки у нового менеджера', (await leadsOf(m3)) === m3LeadsBefore + m2LeadsNow && (await ordersOf(m3)) >= m2OrdersNow && m2OrdersNow > 0);
check('переданные лиды — в этапах нового менеджера', Number((await db.query(
  'select count(*) from "Lead" l join "Stage" s on s.id=l."stageId" where l."assignedManagerId"=$1 and s."ownerId"<>$1', [m3])).rows[0].count) === 0);
check('этапы удалённого менеджера удалены', Number((await db.query('select count(*) from "Stage" where "ownerId"=$1', [m2])).rows[0].count) === 0);
p = await page('/leads', MGR2d);
check('сессия удалённого не работает', p.status === 307, `${p.status} ${p.location}`);
p = await page('/leads?manager=' + m2, ADMIN);
check('ссылка на доску удалённого → все доски', p.status === 307 && p.location === '/leads', `${p.status} ${p.location}`);
p = await page('/users', ADMIN);
check('/users без удалённых', p.status === 200 && !p.html.includes('manager2@detroid.ru') && p.html.includes('Удалить сотрудника'));
const MGR3d = (await login('petr@detroid.ru', 'PetrNewPass1')).cookie;
p = await page('/leads', MGR3d);
check(`новый владелец видит переданные лиды (${m3Name})`, p.status === 200 && p.html.includes('СтройГрупп'), p.status);
