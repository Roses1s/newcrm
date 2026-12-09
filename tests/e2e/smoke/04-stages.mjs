// Автотест, часть 04: Этапы — у каждого менеджера свои.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { BASE, UPLOADS, action, check, db, login, page, stageOf } from '../lib.mjs';
import { adminId, m1, m2 } from './01-auth-users.mjs';

console.log('\n▶ Этапы: у каждого менеджера свои (этап 8)');
{
  const MGR1s = (await login('manager1@detroid.ru', 'manager123')).cookie;
  const MGR2s = (await login('manager2@detroid.ru', 'manager123')).cookie;
  const ADMs = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  const DEFAULTS = ['Новый', 'Перезвонить', 'Вышел на ЛПР', 'Потенциальный', 'Уехали, ждем заявку'];
  const namesOf = async (id) => (await db.query('select name from "Stage" where "ownerId"=$1 order by position', [id])).rows.map((x) => x.name);
  check('стандартные этапы у менеджеров', JSON.stringify(await namesOf(m1)) === JSON.stringify(DEFAULTS) && JSON.stringify(await namesOf(m2)) === JSON.stringify(DEFAULTS),
    JSON.stringify(await namesOf(m1)));
  // 0.14.2: старые «Уехали» + «Ждем заявку» объединены (prepare-db, шаг 6), лиды перенесены.
  const merged = (await db.query(`select l.company, s.name from "Lead" l join "Stage" s on s.id=l."stageId" where l.company in ('ООО «ФудМаркет»', 'ИП Гребнев')`)).rows;
  check('«Уехали» и «Ждем заявку» объединены в «Уехали, ждем заявку» вместе с лидами', merged.length === 2 && merged.every((x) => x.name === 'Уехали, ждем заявку')
    && Number((await db.query(`select count(*) from "Stage" where name in ('Уехали', 'Ждем заявку')`)).rows[0].count) === 0, JSON.stringify(merged));
  check('у всех лидов есть этап своего менеджера', Number((await db.query(
    'select count(*) from "Lead" l left join "Stage" s on s.id=l."stageId" where s.id is null or s."ownerId"<>l."assignedManagerId"')).rows[0].count) === 0);

  let p = await page('/leads', MGR1s + '; sidebar_state=open');
  check('менеджер: колонки из его этапов + «Добавить этап»', p.status === 200 && DEFAULTS.every((n) => p.html.includes(`data-stage-column="${n}"`)) && p.html.includes('Добавить этап')
    && p.html.includes('class="w-44 shrink-0 pt-1"'));
  check('кнопка «Создать лид» (h-8) и заголовок «Воронка лидов»', /<button[^>]*h-8[^>]*>.{0,400}Создать лид/s.test(p.html) && p.html.includes('>Воронка лидов</h1>'));
  check('плиток-показателей над доской нет (0.11.2)', !p.html.includes('data-board-kpi') && !p.html.includes('Лидов в работе'));
  check('карточка: звёзды, часы, аватар, тег менеджера', p.html.includes('aria-label="Приоритет: Высокий приоритет"') && p.html.includes('Звонок не запланирован')
    && p.html.includes((await db.query('select name from "User" where id=$1', [m1])).rows[0].name + '</span>'));
  p = await page('/leads', ADMs);
  check('админ (все доски): подсказка, этапы не редактируются', p.html.includes('У каждого менеджера свои этапы') && !p.html.includes('Добавить этап'));
  p = await page('/leads?manager=' + m1, ADMs);
  check('админ на доске менеджера может менять этапы', p.html.includes('Добавить этап'));

  // Создание
  let r = await action('createStage', [{ name: '  Тендер  ' }], { cookie: MGR1s });
  check('менеджер создаёт этап (в конец)', r.data?.ok === true && r.data.stage.name === 'Тендер' && r.data.stage.position === 5, JSON.stringify(r.data));
  const tender = r.data?.stage;
  r = await action('createStage', [{ name: 'тендер' }], { cookie: MGR1s });
  check('дубль названия — ошибка', r.data?.ok === false && String(r.data.error).includes('уже есть'), JSON.stringify(r.data));
  r = await action('createStage', [{ name: '   ' }], { cookie: MGR1s });
  check('пустое название — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'x'.repeat(41) }], { cookie: MGR1s });
  check('слишком длинное название — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'Админский' }], { cookie: ADMs });
  check('админ без выбранной доски не создаёт этап', r.data?.ok === false && String(r.data.error).includes('доску менеджера'), JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'Админский', managerId: adminId }], { cookie: ADMs });
  check('этапы только у менеджеров', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('createStage', [{ name: 'Только у второго', managerId: m2 }], { cookie: ADMs });
  check('админ создаёт этап на доске менеджера', r.data?.ok === true && r.data.stage.ownerId === m2, JSON.stringify(r.data));
  const second = r.data?.stage;
  r = await action('createStage', [{ name: 'Чужой', managerId: m2 }], { cookie: MGR1s });
  check('менеджер создаёт этап только себе', r.data?.ok === true && r.data.stage.ownerId === m1, JSON.stringify(r.data));
  const own = r.data?.stage;
  p = await page('/leads', MGR1s);
  check('этапы не общие: чужого этапа нет на доске', p.html.includes('data-stage-column="Тендер"') && !p.html.includes('Только у второго'));
  p = await page('/leads', MGR2s);
  check('…и у второго менеджера свой набор', p.html.includes('data-stage-column="Только у второго"') && !p.html.includes('data-stage-column="Тендер"'));

  // Переименование и цвет
  r = await action('renameStage', [tender.id, 'Тендер / конкурс'], { cookie: MGR2s });
  check('чужой этап не переименовать', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('renameStage', [tender.id, 'Новый'], { cookie: MGR1s });
  check('переименование в существующее — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('renameStage', [tender.id, 'Тендер / конкурс'], { cookie: MGR1s });
  check('переименование этапа', r.data?.ok === true && (await db.query('select name from "Stage" where id=$1', [tender.id])).rows[0].name === 'Тендер / конкурс', JSON.stringify(r.data));
  const nv = await stageOf(m1, 'Новый');
  const inNew = (await db.query('select id from "Lead" where "stageId"=$1', [nv.id])).rows.map((x) => x.id);
  r = await action('renameStage', [nv.id, 'Новые'], { cookie: MGR1s });
  check('переименование этапа с лидами — запись в истории', r.data?.ok === true && inNew.length > 0 && Number((await db.query(
    `select count(*) from "LeadEvent" where "leadId" = any($1) and text = 'Этап «Новый» переименован в «Новые»'`, [inNew])).rows[0].count) === inNew.length);
  r = await action('renameStage', [nv.id, 'Новый'], { cookie: ADMs });
  check('админ переименовывает этап менеджера', r.data?.ok === true, JSON.stringify(r.data));
  r = await action('setStageColor', [tender.id, 'red; drop'], { cookie: MGR1s });
  check('некорректный цвет — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('setStageColor', [tender.id, 'pink'], { cookie: MGR1s });
  check('смена цвета этапа', r.data?.ok === true && (await db.query('select color from "Stage" where id=$1', [tender.id])).rows[0].color === 'pink', JSON.stringify(r.data));

  // Порядок
  const ids1 = (await db.query('select id from "Stage" where "ownerId"=$1 order by position', [m1])).rows.map((x) => x.id);
  r = await action('reorderStages', [{ ids: [...ids1].reverse() }], { cookie: MGR1s });
  check('перестановка этапов', r.data?.ok === true && (await namesOf(m1))[0] === 'Чужой', JSON.stringify(r.data));
  r = await action('reorderStages', [{ ids: ids1.slice(1) }], { cookie: MGR1s });
  check('неполный список этапов — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('reorderStages', [{ ids: [...ids1.slice(1), second.id] }], { cookie: MGR1s });
  check('чужой этап в списке — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('reorderStages', [{ ids: ids1, managerId: m1 }], { cookie: ADMs });
  check('админ возвращает порядок на доске менеджера', r.data?.ok === true && (await namesOf(m1))[0] === 'Новый', JSON.stringify(r.data));

  // Удаление
  const ivan = (await db.query(`select id, "stageId", position from "Lead" where company='ООО «Сибирь-Авто»'`)).rows[0];
  await action('setLeadStage', [ivan.id, tender.id], { cookie: MGR1s, path: '/leads/' + ivan.id });
  r = await action('deleteStage', [tender.id, null], { cookie: MGR1s });
  check('этап с лидами без выбора этапа не удалить', r.data?.ok === false && String(r.data.error).includes('перенести'), JSON.stringify(r.data));
  r = await action('deleteStage', [tender.id, second.id], { cookie: MGR1s });
  check('перенос в этап другого менеджера — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('deleteStage', [tender.id, own.id], { cookie: MGR2s });
  check('чужой этап не удалить', r.data?.ok === false, JSON.stringify(r.data));
  const back = (await db.query('select id, name from "Stage" where id=$1', [ivan.stageId])).rows[0];
  const backCount = Number((await db.query('select count(*) from "Lead" where "stageId"=$1', [back.id])).rows[0].count);
  r = await action('deleteStage', [tender.id, back.id], { cookie: MGR1s });
  const ivanNow = (await db.query('select "stageId", position from "Lead" where id=$1', [ivan.id])).rows[0];
  check('удаление этапа с переносом лидов (в конец колонки)', r.data?.ok === true && r.data.moved === 1 && ivanNow.stageId === back.id && ivanNow.position === backCount, JSON.stringify({ r: r.data, ivanNow, backCount }));
  const evDel = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [ivan.id])).rows[0];
  check('перенос при удалении записан в историю', evDel?.changes?.[0]?.from === 'Тендер / конкурс (удалён)' && evDel.changes[0].to === back.name, JSON.stringify(evDel));
  r = await action('deleteStage', [own.id, null], { cookie: MGR1s });
  check('удаление пустого этапа', r.data?.ok === true && r.data.moved === 0, JSON.stringify(r.data));
  r = await action('deleteStage', [second.id, null], { cookie: ADMs });
  check('админ удаляет этап менеджера', r.data?.ok === true, JSON.stringify(r.data));
  check('позиции этапов без дыр', JSON.stringify((await db.query('select position from "Stage" where "ownerId"=$1 order by position', [m1])).rows.map((x) => x.position)) === '[0,1,2,3,4]');
  check('ничего не потеряно: этапы снова стандартные', JSON.stringify(await namesOf(m1)) === JSON.stringify(DEFAULTS) && JSON.stringify(await namesOf(m2)) === JSON.stringify(DEFAULTS));
  await action('reorderLeads', [[{ stageId: back.id, ids: (await db.query('select id from "Lead" where "stageId"=$1 order by position', [back.id])).rows.map((x) => x.id) }]], { cookie: MGR1s });

  console.log('\n▶ Приоритет (звёзды)');
  const tl = (await db.query(`select id, priority from "Lead" where company='ООО «ТрансЛогистик»'`)).rows[0];
  const evPBefore = Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [tl.id])).rows[0].count);
  r = await action('setLeadPriority', [tl.id, 2], { cookie: MGR1s });
  const evP = (await db.query(`select changes from "LeadEvent" where "leadId"=$1 order by "createdAt" desc limit 1`, [tl.id])).rows[0];
  check('смена приоритета', r.data?.ok === true && (await db.query('select priority from "Lead" where id=$1', [tl.id])).rows[0].priority === 2, JSON.stringify(r.data));
  check('приоритет в историю не пишется (0.12.2)', Number((await db.query('select count(*) from "LeadEvent" where "leadId"=$1', [tl.id])).rows[0].count) === evPBefore
    && !(evP?.changes ?? []).some((c) => c.field === 'Приоритет'), JSON.stringify(evP));
  for (const bad of [4, -1, 1.5, '2']) {
    r = await action('setLeadPriority', [tl.id, bad], { cookie: MGR1s });
    check(`некорректный приоритет ${JSON.stringify(bad)} — ошибка`, r.data?.ok === false, JSON.stringify(r.data));
  }
  r = await action('setLeadPriority', [tl.id, 0], { cookie: MGR2s });
  check('чужой менеджер не меняет приоритет', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('setLeadPriority', [tl.id, 0], { cookie: MGR1s });
  check('сброс приоритета до 0', r.data?.ok === true && (await db.query('select priority from "Lead" where id=$1', [tl.id])).rows[0].priority === 0);
  p = await page('/leads', MGR1s);
  check('на карточке 0 звёзд после сброса', p.html.includes('aria-label="Приоритет: Без приоритета"'));
  await action('setLeadPriority', [tl.id, tl.priority], { cookie: MGR1s });
  p = await page('/clients', ADMs);
  check('«Клиенты»: название этапа из воронки менеджера', p.html.includes('Перезвонить') && p.html.includes('Вышел на ЛПР'));

  console.log('\n▶ Удаление записей чаттера');
  r = await action('addComment', [tl.id, 'Запись менеджера на удаление'], { cookie: MGR1s, path: '/leads/' + tl.id });
  const noteM = r.data?.item?.id;
  r = await action('addComment', [tl.id, 'Запись админа'], { cookie: ADMs, path: '/leads/' + tl.id });
  const noteA = r.data?.item?.id;
  r = await action('deleteFeedItem', [tl.id, 'note', noteA], { cookie: MGR1s, path: '/leads/' + tl.id });
  check('менеджер удаляет запись админа (0.12.2)', r.data?.ok === true && Number((await db.query('select count(*) from "Comment" where id=$1', [noteA])).rows[0].count) === 0, JSON.stringify(r.data));
  r = await action('deleteFeedItem', [tl.id, 'note', noteM], { cookie: MGR2s, path: '/leads/' + tl.id });
  check('чужой менеджер не удаляет записи лида', r.data?.ok === false, JSON.stringify(r.data));
  r = await action('deleteFeedItem', [tl.id, 'note', noteM], { cookie: MGR1s, path: '/leads/' + tl.id });
  check('автор удаляет свою запись', r.data?.ok === true && Number((await db.query('select count(*) from "Comment" where id=$1', [noteM])).rows[0].count) === 0, JSON.stringify(r.data));
  r = await action('addComment', [tl.id, 'Запись менеджера для админа'], { cookie: MGR1s, path: '/leads/' + tl.id });
  r = await action('deleteFeedItem', [tl.id, 'note', r.data?.item?.id], { cookie: ADMs, path: '/leads/' + tl.id });
  check('админ удаляет любую запись', r.data?.ok === true, JSON.stringify(r.data));
  const evMine = (await db.query(`select id from "LeadEvent" where "leadId"=$1 and "authorId"=$2 order by "createdAt" desc limit 1`, [tl.id, m1])).rows[0];
  r = await action('deleteFeedItem', [tl.id, 'event', evMine.id], { cookie: MGR1s, path: '/leads/' + tl.id });
  check('удаление записи истории («… (Этап)»)', r.data?.ok === true && Number((await db.query('select count(*) from "LeadEvent" where id=$1', [evMine.id])).rows[0].count) === 0, JSON.stringify(r.data));
  await db.query(`insert into "LeadEvent"(id, "leadId", "authorId", "authorName", changes, "createdAt") values ('zsysev1', $1, null, 'Система', '[{"field":"Этап","from":"Новый","to":"Перезвонить"}]', now())`, [tl.id]);
  const evOther = (await db.query(`select id from "LeadEvent" where "leadId"=$1 and ("authorId" is null or "authorId"<>$2) limit 1`, [tl.id, m1])).rows[0];
  check('есть чужая/системная запись истории для проверки', !!evOther);
  if (evOther) {
    r = await action('deleteFeedItem', [tl.id, 'event', evOther.id], { cookie: MGR1s, path: '/leads/' + tl.id });
    check('менеджер удаляет и чужую/системную запись истории (0.12.2)', r.data?.ok === true && Number((await db.query('select count(*) from "LeadEvent" where id=$1', [evOther.id])).rows[0].count) === 0, JSON.stringify(r.data));
  }
  r = await action('deleteFeedItem', [tl.id, 'hack', noteA], { cookie: ADMs, path: '/leads/' + tl.id });
  check('неизвестный тип записи — ошибка', r.data?.ok === false, JSON.stringify(r.data));
  // запись с файлом: файл удаляется с диска
  const fd = new FormData();
  fd.append('file', new Blob(['удали меня'], { type: 'text/plain' }), 'удалить.txt');
  const up = await (await fetch(`${BASE}/api/leads/${tl.id}/attachments`, { method: 'POST', body: fd, headers: { Cookie: MGR1s } })).json();
  r = await action('addComment', [tl.id, 'с файлом', [up.attachment.id]], { cookie: MGR1s, path: '/leads/' + tl.id });
  const fileOnDisk = fs.existsSync(path.join(UPLOADS, up.attachment.id));
  r = await action('deleteFeedItem', [tl.id, 'note', r.data.item.id], { cookie: MGR1s, path: '/leads/' + tl.id });
  const fr = await fetch(`${BASE}/api/attachments/${up.attachment.id}`, { headers: { Cookie: MGR1s } });
  check('запись с файлом удалена вместе с файлом (БД и диск)', r.data?.ok === true && fileOnDisk && !fs.existsSync(path.join(UPLOADS, up.attachment.id)) && fr.status === 404,
    JSON.stringify({ r: r.data, fileOnDisk, status: fr.status }));
  const pl = await page('/leads/' + tl.id, MGR1s);
  check('в чаттере есть кнопка удаления записи', pl.html.includes('aria-label="Удалить запись"'));
}
