// Автотест, часть 25: 0.19.16 — файлы при правке сообщения чаттера: заменить на
// месте, убрать, прикрепить новые; лимиты, права, удаление с диска, журнал.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { BASE, ROOT, UPLOADS, action, check, db, login, page } from '../lib.mjs';

console.log('\n▶ 0.19.16: файлы при правке сообщения');
{
  const M = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  const B = (await login('calls-b@detroid.ru', 'CallsPass123')).cookie;
  const ADM = (await login('admin@detroid.ru', 'NewAdminPass1')).cookie;
  let r = await action('createLead', [{ company: 'ООО «Файлы в правке»', phone: '+7 900 019-16-01' }], { cookie: M });
  const leadId = r.data?.lead?.id;
  const P = { cookie: M, path: `/leads/${leadId}` };
  const upload = async (cookie, name, body = 'данные ' + name, orderId = null, lead = leadId) => {
    const fd = new FormData();
    fd.append('file', new Blob([body], { type: 'text/plain' }), name);
    if (orderId) fd.append('orderId', orderId);
    const res = await fetch(`${BASE}/api/leads/${lead}/attachments`, { method: 'POST', body: fd, headers: { Cookie: cookie } });
    return (await res.json().catch(() => null))?.attachment;
  };
  const filesOf = async (id) => (await db.query('select id, "fileName" n from "Attachment" where "commentId"=$1 order by "createdAt", id', [id])).rows;
  const names = async (id) => (await filesOf(id)).map((x) => x.n).join(',');
  const onDisk = (id) => fs.existsSync(path.join(UPLOADS, id));
  const editedAt = async (id) => (await db.query('select "editedAt" e from "Comment" where id=$1', [id])).rows[0]?.e;

  const a1 = await upload(M, 'a.txt'), a2 = await upload(M, 'b.txt'), a3 = await upload(M, 'c.txt');
  const note = (await action('addComment', [leadId, 'С файлами', [a1.id, a2.id, a3.id], null], P)).data?.item;
  check('сообщение с тремя файлами', note?.attachments?.length === 3 && (await names(note.id)) === 'a.txt,b.txt,c.txt', JSON.stringify(note).slice(0, 200));

  // Замена на месте.
  const nb = await upload(M, 'b-new.txt');
  r = await action('editComment', [leadId, note.id, 'С файлами', null, { replace: [{ from: a2.id, to: nb.id }] }], P);
  check('замена: новый файл на месте старого, порядок прежний', r.data?.ok === true && (await names(note.id)) === 'a.txt,b-new.txt,c.txt' && r.data.item.attachments.map((x) => x.fileName).join(',') === 'a.txt,b-new.txt,c.txt', JSON.stringify(r.data).slice(0, 250));
  check('замена: старый файл удалён из базы и с диска, новый — на диске', !(await db.query('select 1 from "Attachment" where id=$1', [a2.id])).rowCount && !onDisk(a2.id) && onDisk(nb.id));
  check('правка файлов ставит «(изменено)»', r.data?.item?.editedAt && (await editedAt(note.id)) !== null);

  // Убрать + добавить разом.
  const n4 = await upload(M, 'd.txt'), n5 = await upload(M, 'e.txt');
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { remove: [a1.id], add: [n4.id, n5.id] }], P);
  check('убрать и прикрепить разом: новые — в конце', r.data?.ok === true && (await names(note.id)) === 'b-new.txt,c.txt,d.txt,e.txt' && !onDisk(a1.id), JSON.stringify(r.data).slice(0, 200));

  // Ошибки — сообщение не меняется.
  const before = await names(note.id);
  const fx = await upload(M, 'x.txt');
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { remove: ['нет-такого'] }], P);
  check('убрать чужой/несуществующий файл — ошибка', r.data?.error === 'Файл сообщения не найден — обновите страницу', JSON.stringify(r.data));
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { add: [n4.id] }], P);
  check('добавить уже прикреплённый файл — ошибка', r.data?.error === 'Файл не найден — загрузите его заново', JSON.stringify(r.data));
  const other = (await action('addComment', [leadId, 'Другое', [], null], P)).data?.item;
  const fo = await upload(M, 'other.txt');
  await action('editComment', [leadId, other.id, 'Другое', null, { add: [fo.id] }], P);
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { add: [fo.id] }], P);
  check('файл другого сообщения — нельзя забрать', r.data?.error === 'Файл не найден — загрузите его заново' && (await names(other.id)) === 'other.txt', JSON.stringify(r.data));
  const fAdm = await upload(ADM, 'admin.txt');
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { add: [fAdm.id] }], P);
  check('чужая загрузка (Admin) — нельзя прикрепить', r.data?.error === 'Файл не найден — загрузите его заново', JSON.stringify(r.data));
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { remove: [n4.id], replace: [{ from: n4.id, to: fx.id }] }], P);
  check('один файл и убрать, и заменить — ошибка', r.data?.error === 'Файл сообщения не найден — обновите страницу', JSON.stringify(r.data));
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { add: 'x' }], P);
  check('некорректный запрос — ошибка', r.data?.error === 'Некорректный запрос', JSON.stringify(r.data));
  const many = [];
  for (let i = 0; i < 7; i++) many.push((await upload(M, `m${i}.txt`)).id);
  r = await action('editComment', [leadId, note.id, 'С файлами (новые)', null, { add: many }], P);
  check('больше 10 файлов — ошибка', r.data?.error === 'Не больше 10 файлов в одной записи', JSON.stringify(r.data));
  const all = (await filesOf(note.id)).map((x) => x.id);
  r = await action('editComment', [leadId, note.id, '', null, { remove: all }], P);
  check('убрать все файлы и текст — «Пустой комментарий»', r.data?.error === 'Пустой комментарий', JSON.stringify(r.data));
  check('после ошибок сообщение не изменилось, файлы на диске', (await names(note.id)) === before && all.every(onDisk) && (await db.query('select text from "Comment" where id=$1', [note.id])).rows[0].text === 'С файлами (новые)');
  r = await action('editComment', [leadId, note.id, 'Только текст', null, { remove: all }], P);
  check('все файлы убрать можно, если есть текст', r.data?.ok === true && (await names(note.id)) === '' && !all.some(onDisk), JSON.stringify(r.data).slice(0, 160));
  r = await action('editComment', [leadId, note.id, '', null, { add: [fx.id] }], P);
  check('стереть текст можно, если добавлен файл', r.data?.ok === true && (await names(note.id)) === 'x.txt' && r.data.item.text === '', JSON.stringify(r.data).slice(0, 160));
  r = await action('editComment', [leadId, note.id, 'Без изменений файлов', null], P);
  check('правка только текста (без files) — файлы на месте', r.data?.ok === true && (await names(note.id)) === 'x.txt');

  // Права.
  const bFile = await upload(B, 'b.txt', 'x', null);
  r = await action('editComment', [leadId, note.id, 'Без изменений файлов', null, { add: [bFile?.id ?? 'нет'] }], { cookie: B, path: `/leads/${leadId}` });
  check('чужой менеджер не меняет файлы', r.data?.error === 'Запись не найдена' && (await names(note.id)) === 'x.txt', JSON.stringify(r.data));
  const adminNote = (await action('addComment', [leadId, 'Запись админа', [], null], { cookie: ADM, path: `/leads/${leadId}` })).data?.item;
  const mf = await upload(M, 'mine.txt');
  r = await action('editComment', [leadId, adminNote.id, 'Запись админа', null, { add: [mf.id] }], P);
  check('менеджер не меняет файлы чужого сообщения', r.data?.error === 'Изменить можно только своё сообщение' && (await names(adminNote.id)) === '', JSON.stringify(r.data));
  const af = await upload(ADM, 'by-admin.txt');
  r = await action('editComment', [leadId, note.id, 'Без изменений файлов', null, { replace: [{ from: fx.id, to: af.id }] }], { cookie: ADM, path: `/leads/${leadId}` });
  check('Admin заменяет файл в чужом сообщении (своей загрузкой)', r.data?.ok === true && (await names(note.id)) === 'by-admin.txt' && !onDisk(fx.id), JSON.stringify(r.data).slice(0, 160));

  // Чаттер заявки: файлы заявки — только к сообщениям заявки.
  r = await action('createOrder', [leadId, {
    status: 'NEW', loadingStops: [{ city: 'Москва' }], unloadingStops: [{ city: 'Тула' }],
    loadingDate: null, unloadingDate: null, cargo: null, weightTons: null, volumeM3: null, vehicleType: null, clientRate: 1000, carrierRate: 800,
  }], { cookie: M, path: '/orders' });
  const order = r.data?.order;
  const OP = { cookie: M, path: `/orders/${order?.number}` };
  const onote = (await action('addComment', [leadId, 'Заявка', [], order?.id], OP)).data?.item;
  const leadFile = await upload(M, 'lead-file.txt');
  r = await action('editComment', [leadId, onote?.id, 'Заявка', order?.id, { add: [leadFile.id] }], OP);
  check('файл чаттера лида нельзя прикрепить к сообщению заявки', r.data?.error === 'Файл не найден — загрузите его заново', JSON.stringify(r.data));
  const orderFile = await upload(M, 'order-file.txt', 'x', order?.id);
  r = await action('editComment', [leadId, onote?.id, 'Заявка', order?.id, { add: [orderFile.id] }], OP);
  check('файл заявки прикрепляется к сообщению заявки', r.data?.ok === true && (await names(onote.id)) === 'order-file.txt', JSON.stringify(r.data).slice(0, 160));

  // Журнал.
  const logFile = process.env.E2E_APP_LOG;
  if (logFile && fs.existsSync(logFile)) {
    await new Promise((res) => setTimeout(res, 300));
    const lines = fs.readFileSync(logFile, 'utf8').split('\n').filter((l) => l.includes('| изменено примечание |') && l.includes(`id="${note.id}"`));
    check('AUDIT: убранные файлы и сколько добавлено', lines.some((l) => l.includes('removed="b.txt"') && l.includes('added=1')) && lines.some((l) => l.includes('removed="a.txt"') && l.includes('added=2')), lines.slice(-3).join('\n'));
  }

  // Страница: блок файлов в режиме правки собирается в клиенте — проверяем исходник.
  const src = fs.readFileSync(path.join(ROOT, 'src/components/leads/lead-chatter.tsx'), 'utf8');
  check('правка: «Заменить файл», «Убрать файл», «Прикрепить файл», вставка и перетаскивание',
    src.includes('aria-label={`Заменить файл ${sl.existing.fileName}`}') && src.includes('Прикрепить файл') && src.includes('data-edit-files')
    && /onPaste=\{\(e\) => \{\s*if \(e\.clipboardData\.files\.length\) \{\s*e\.preventDefault\(\);\s*addFiles/.test(src) && /onDrop=\{\(e\) => \{\s*if \(e\.dataTransfer\.files\.length\) \{\s*e\.preventDefault\(\);\s*addFiles/.test(src));
  check('отмена правки убирает загруженные файлы с сервера', /function cancelEdit\(\) \{[\s\S]{0,200}dropPending\(sl\.upload\?\.attachment\)/.test(src));
  const html = (await page(`/leads/${leadId}`, M)).html;
  check('страница лида открывается, файлы сообщения видны', html.includes(`data-feed-id="${note.id}"`) && html.includes('by-admin.txt'));

  if (order) await action('deleteOrder', [order.id], { cookie: M, path: '/orders' });
  await action('deleteLead', [leadId], { cookie: M });
}
