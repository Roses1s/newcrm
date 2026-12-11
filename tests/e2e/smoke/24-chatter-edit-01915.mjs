// Автотест, часть 24: 0.19.15 — правка сообщений в чаттере: своё — автору, любое —
// Admin; отметка «(изменено)»; события истории не правятся; журнал AUDIT.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, action, check, db, login, page } from '../lib.mjs';

console.log('\n▶ 0.19.15: правка сообщений в чаттере');
{
  const M = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  const B = (await login('calls-b@detroid.ru', 'CallsPass123')).cookie;
  const ADM = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  let r = await action('createLead', [{ company: 'ООО «Правка чаттера»', phone: '+7 900 019-15-01' }], { cookie: M });
  const leadId = r.data?.lead?.id;
  const P = { cookie: M, path: `/leads/${leadId}` };
  const row = async (id) => (await db.query('select text, "editedAt" e, "createdAt" c from "Comment" where id=$1', [id])).rows[0];
  const events = async () => Number((await db.query('select count(*) n from "LeadEvent" where "leadId"=$1', [leadId])).rows[0].n);

  const mine = (await action('addComment', [leadId, 'Перезвонить в среду', [], null], P)).data?.item;
  const adminNote = (await action('addComment', [leadId, 'Запись админа', [], null], { cookie: ADM, path: `/leads/${leadId}` })).data?.item;
  check('новое сообщение — без отметки «изменено»', mine?.editedAt === null && (await row(mine.id)).e === null, JSON.stringify(mine));
  const created0 = (await row(mine.id)).c.getTime();
  const ev0 = await events();

  r = await action('editComment', [leadId, mine.id, '  Перезвонить в четверг\nпосле обеда  ', null], P);
  const r1 = await row(mine.id);
  check('автор меняет своё сообщение: текст (обрезаны пробелы, перенос строки сохранён), editedAt',
    r.data?.ok === true && r.data.item.text === 'Перезвонить в четверг\nпосле обеда' && r.data.item.editedAt && r1.text === 'Перезвонить в четверг\nпосле обеда' && r1.e !== null,
    JSON.stringify(r.data).slice(0, 200));
  check('время и порядок сообщения не меняются', r1.c.getTime() === created0 && r.data?.item?.createdAt === mine.createdAt);
  const edited1 = r1.e.getTime();
  r = await action('editComment', [leadId, mine.id, 'Перезвонить в четверг\nпосле обеда', null], P);
  check('тот же текст — ничего не меняется (editedAt прежний)', r.data?.ok === true && (await row(mine.id)).e.getTime() === edited1, JSON.stringify(r.data).slice(0, 160));
  check('правка не пишется в чаттер', (await events()) === ev0, `${ev0} → ${await events()}`);

  r = await action('editComment', [leadId, adminNote.id, 'Чужое', null], P);
  check('менеджер не меняет чужое сообщение (Admin)', r.data?.error === 'Изменить можно только своё сообщение' && (await row(adminNote.id)).text === 'Запись админа', JSON.stringify(r.data));
  r = await action('editComment', [leadId, mine.id, 'Поправил админ', null], { cookie: ADM, path: `/leads/${leadId}` });
  check('Admin меняет любое сообщение', r.data?.ok === true && (await row(mine.id)).text === 'Поправил админ', JSON.stringify(r.data).slice(0, 160));
  r = await action('editComment', [leadId, mine.id, 'Чужой менеджер', null], { cookie: B, path: `/leads/${leadId}` });
  check('менеджер без доступа к лиду — запись не найдена', r.data?.error === 'Запись не найдена' && (await row(mine.id)).text === 'Поправил админ', JSON.stringify(r.data));
  r = await action('editComment', [leadId, mine.id, 'Без входа', null], { path: `/leads/${leadId}` });
  check('без входа — нельзя', r.data?.ok !== true && (await row(mine.id)).text === 'Поправил админ', JSON.stringify(r.data ?? r.status));

  for (const [bad, err] of [['   ', 'Пустой комментарий'], ['', 'Пустой комментарий'], ['x'.repeat(5001), 'Комментарий длиннее 5000 символов'], [42, 'Пустой комментарий']]) {
    r = await action('editComment', [leadId, mine.id, bad, null], P);
    check(`текст ${typeof bad === 'string' ? `«${bad.slice(0, 5)}…» (${bad.length})` : bad} — «${err}»`, r.data?.error === err && (await row(mine.id)).text === 'Поправил админ', JSON.stringify(r.data).slice(0, 160));
  }
  r = await action('editComment', [leadId, mine.id, 'Свой текст снова', null], P);
  check('автор снова правит своё (после правки админом)', r.data?.ok === true, JSON.stringify(r.data).slice(0, 160));

  // Сообщение с файлом — текст можно стереть.
  const withFile = (await action('addComment', [leadId, 'Договор во вложении', [], null], P)).data?.item;
  await db.query(`insert into "Attachment" (id, "leadId", "commentId", "fileName", "mimeType", size) values ($1, $2, $3, 'dogovor.pdf', 'application/pdf', 10)`, [`att-edit-${Date.now()}`, leadId, withFile.id]);
  r = await action('editComment', [leadId, withFile.id, '', null], P);
  check('сообщение с файлом: текст можно стереть, файл остаётся', r.data?.ok === true && r.data.item.text === '' && r.data.item.attachments.length === 1, JSON.stringify(r.data).slice(0, 200));

  // События истории не правятся; чужой чаттер (лида ↔ заявки) — тоже.
  const ev = (await db.query('select id from "LeadEvent" where "leadId"=$1 limit 1', [leadId])).rows[0];
  if (ev) {
    r = await action('editComment', [leadId, ev.id, 'Взлом истории', null], P);
    check('событие истории не правится', r.data?.error === 'Запись не найдена', JSON.stringify(r.data));
  }
  r = await action('createOrder', [leadId, {
    status: 'NEW', loadingStops: [{ city: 'Москва' }], unloadingStops: [{ city: 'Тула' }],
    loadingDate: null, unloadingDate: null, cargo: null, weightTons: null, volumeM3: null, vehicleType: null, clientRate: 1000, carrierRate: 800,
  }], { cookie: M, path: '/orders' });
  const order = r.data?.order;
  const OP = { cookie: M, path: `/orders/${order?.number}` };
  const orderNote = (await action('addComment', [leadId, 'Примечание заявки', [], order?.id], OP)).data?.item;
  r = await action('editComment', [leadId, orderNote?.id, 'Через чаттер лида', null], P);
  const r2 = await action('editComment', [leadId, mine.id, 'Через чаттер заявки', order?.id], OP);
  check('запись правится только из своего чаттера (лида ↔ заявки)', r.data?.error === 'Запись не найдена' && r2.data?.error === 'Запись не найдена', JSON.stringify([r.data, r2.data]));
  r = await action('editComment', [leadId, orderNote?.id, 'Примечание заявки (исправлено)', order?.id], OP);
  check('сообщение в чаттере заявки правится', r.data?.ok === true && (await row(orderNote.id)).text === 'Примечание заявки (исправлено)', JSON.stringify(r.data).slice(0, 160));

  // Страницы: карандаш у своих сообщений, «(изменено)».
  const flat = (html) => html.replace(/<!-- -->/g, '');
  const article = (html, id) => { const i = html.indexOf(`data-feed-id="${id}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</article>', i)); };
  let html = flat((await page(`/leads/${leadId}`, M)).html);
  const aMine = article(html, mine.id);
  const aAdmin = article(html, adminNote.id);
  check('лид: у своего сообщения — «Изменить сообщение» и «(изменено)» с датой правки', aMine.includes('aria-label="Изменить сообщение"') && /data-edited[^>]*>\(изменено\)</.test(aMine) && /title="Изменено [^"]+"/.test(aMine), aMine.slice(0, 500));
  check('лид: у чужого сообщения (Admin) — без «Изменить», удалить можно', !aAdmin.includes('Изменить сообщение') && aAdmin.includes('aria-label="Удалить запись"'), aAdmin.slice(0, 300));
  check('лид: у неизменённого сообщения нет «(изменено)»', !article(html, adminNote.id).includes('(изменено)'));
  const evId = ev?.id;
  if (evId) check('лид: у события истории нет «Изменить»', !article(html, evId).includes('Изменить сообщение'));
  html = flat((await page(`/leads/${leadId}`, ADM)).html);
  check('Admin: «Изменить» у любого сообщения', article(html, mine.id).includes('Изменить сообщение') && article(html, adminNote.id).includes('Изменить сообщение'));
  html = flat((await page(`/orders/${order?.number}`, M)).html);
  check('заявка: у своего сообщения — «Изменить» и «(изменено)»', article(html, orderNote.id).includes('Изменить сообщение') && article(html, orderNote.id).includes('(изменено)'));

  // Лид в отказе — только чтение.
  const reasons = (await action('listRefusalReasons', [], { cookie: M })).data?.reasons ?? [];
  r = await action('refuseLead', [leadId, reasons.find((x) => x.name === 'Дорого')?.id, ''], P);
  const refused = r.data?.ok === true;
  r = await action('editComment', [leadId, mine.id, 'В отказе', null], P);
  check('лид в отказе: сообщение не правится', refused && r.data?.ok !== true && (await row(mine.id)).text === 'Свой текст снова', JSON.stringify(r.data));
  html = flat((await page(`/leads/${leadId}`, M)).html);
  check('лид в отказе: на странице нет «Изменить»', refused && html.includes(`data-feed-id="${mine.id}"`) && !html.includes('Изменить сообщение'));

  // Журнал.
  const logFile = process.env.E2E_APP_LOG;
  if (logFile && fs.existsSync(logFile)) {
    await new Promise((res) => setTimeout(res, 300));
    const lines = fs.readFileSync(logFile, 'utf8').split('\n').filter((l) => l.includes('| изменено примечание |'));
    check('AUDIT: «изменено примечание» — кто и начало старого текста',
      lines.some((l) => l.includes('calls-a@detroid.ru (MANAGER)') && l.includes(`id="${mine.id}"`) && l.includes('was="Перезвонить в среду"'))
      && lines.some((l) => l.includes('admin@detroid.ru (ADMIN)') && l.includes(`id="${mine.id}"`)), lines.slice(-3).join('\n'));
  }

  // Схема: поле editedAt — новой миграцией.
  const migs = fs.readdirSync(path.join(ROOT, 'prisma/migrations')).filter((d) => d.endsWith('_comment_edited_at'));
  check('миграция: "Comment"."editedAt" (nullable)', migs.length === 1 && /ADD COLUMN\s+"editedAt" TIMESTAMP\(3\);/.test(fs.readFileSync(path.join(ROOT, 'prisma/migrations', migs[0], 'migration.sql'), 'utf8')));

  await action('takeLead', [leadId], { cookie: M, path: `/leads/${leadId}` });
  if (order) await action('deleteOrder', [order.id], { cookie: M, path: '/orders' });
  r = await action('deleteLead', [leadId], { cookie: M });
  if (r.data?.ok !== true) await action('deleteLead', [leadId], { cookie: ADM });
}
