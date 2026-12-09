// Автотест, часть 21: 0.19.12 — подсказки свёрнутого меню поверх страницы, без полосы
// прокрутки вбок.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, check, login, page } from '../lib.mjs';

console.log('\n▶ 0.19.12: подсказки свёрнутого меню');
{
  const C = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  const p = await page('/leads', C);
  const nav = p.html.match(/<nav class="([^"]*)"/)?.[1] ?? '';
  check('свёрнутое меню: прокрутка вбок отключена (нет полосы со стрелками)', p.html.includes('data-collapsed="true"') && nav.includes('overflow-y-auto') && nav.includes('overflow-x-hidden'), nav);
  check('свёрнутое меню: подсказки не внутри прокручиваемого списка, разделы подписаны (aria-label)', !p.html.includes('group-hover:block') && p.html.includes('aria-label="Города"') && p.html.includes('aria-label="Лиды"'));
  const src = fs.readFileSync(path.join(ROOT, 'src/components/sidebar.tsx'), 'utf8');
  check('подсказка — одна, position: fixed, вне <nav>; «Раздел · N» при бейдже', /<\/nav>\s*\{collapsed && tip && \(\s*<span\s+role="tooltip"/.test(src) && /className="pointer-events-none fixed /.test(src) && src.includes('`${label} · ${badge}`'));
}
