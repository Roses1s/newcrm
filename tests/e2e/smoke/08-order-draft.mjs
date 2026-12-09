// Автотест, часть 08: 0.15.6: черновик новой заявки и устаревшая страница.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { APP, BASE, check } from '../lib.mjs';
import { ADMIN } from './01-auth-users.mjs';

// 0.15.6: черновик формы «Новая заявка», «Очистить форму», закрытие только
// кнопкой, сообщение «Сайт обновился…» для страниц старой версии.
// (Логика черновика — в tests/unit/order-draft.test.ts.)
console.log('\n▶ 0.15.6: черновик новой заявки и устаревшая страница');
{
  const stale = await fetch(BASE + '/orders', {
    method: 'POST',
    headers: { 'Next-Action': '00'.repeat(20) + 'ab', 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'text/x-component', Cookie: ADMIN },
    body: '[]',
  });
  check('неизвестное действие (страница старой версии) — 404 + x-nextjs-action-not-found', stale.status === 404 && stale.headers.get('x-nextjs-action-not-found') === '1', `${stale.status} ${stale.headers.get('x-nextjs-action-not-found')}`);
  const STATIC = path.resolve(APP, '../../static/chunks');
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
  walk(STATIC);
  const form = files.map((f) => fs.readFileSync(f, 'utf8')).find((t) => t.includes('detroid:order-draft:')) ?? '';
  check('форма новой заявки: черновик, «Восстановлен черновик», «Очистить форму» с подтверждением', form.includes('Восстановлен черновик от') && form.includes('Очистить форму') && form.includes('Очистить все поля?') && form.includes('data-order-clear') && form.includes('3e5'));
  // С 0.16.4 запрет закрытия — в общем DialogContent (ui/dialog.tsx), он встраивается в чанк страницы.
  const DLG = /onInteractOutside:(\w+)=>\{null==\w+\|\|\w+\(\1\),\1\.preventDefault\(\)\},onEscapeKeyDown:(\w+)=>\{null==\w+\|\|\w+\(\2\),\2\.preventDefault\(\)\}/;
  const texts = files.map((f) => fs.readFileSync(f, 'utf8'));
  // Общий DialogContent webpack может вынести в отдельный чанк (0.19.1), поэтому:
  // запрет есть в собранном коде + окно с этим заголовком (исходник) берёт общий
  // DialogContent и не переопределяет onInteractOutside / onEscapeKeyDown.
  const dlgBuilt = texts.some((t) => DLG.test(t));
  const SRC = path.resolve(APP, '../../../src');
  const srcFiles = [];
  const walkSrc = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walkSrc(p); else if (p.endsWith('.tsx')) srcFiles.push([p, fs.readFileSync(p, 'utf8')]); } };
  walkSrc(SRC);
  const usesSharedDialog = (needle) => {
    const hit = srcFiles.filter(([, t]) => t.includes(needle));
    return hit.some(([, t]) => t.includes('from "@/components/ui/dialog"') && t.includes('<DialogContent')) && !hit.some(([, t]) => /onInteractOutside|onEscapeKeyDown/.test(t));
  };
  check('окно «Новая заявка» не закрывается кликом мимо и по Esc', dlgBuilt && usesSharedDialog('Очистить форму'));
  // 0.16.4: все окна закрываются только кнопкой «×» / «Отмена» (0.19.1: и «В отказ»).
  for (const title of ['Создать лида', 'Удалить этап', 'Новый пользователь', 'Редактировать пользователя', 'Новый пароль', 'Отключить доступ?', 'Включить доступ?', 'Удалить сотрудника?', '<DialogTitle>В отказ</DialogTitle>']) {
    check(`0.16.4: окно «${title.replace(/<[^>]+>/g, '')}» не закрывается кликом мимо и по Esc`, dlgBuilt && usesSharedDialog(title));
  }
  check('0.16.4: просмотрщик картинок/PDF по-прежнему закрывается по Esc', texts.some((t) => t.includes('data-image-viewer') && /"Escape"===\w+\.key/.test(t)));
  check('«Сайт обновился — обновите страницу (F5)…» в клиентском коде', files.some((f) => fs.readFileSync(f, 'utf8').includes('Сайт обновился — обновите страницу (F5) и повторите.')) && form.includes('Введённые данные сохранятся.'));
}
