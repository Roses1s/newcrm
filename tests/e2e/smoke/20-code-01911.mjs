// Автотест, часть 20: 0.19.11 — «Дата заявки» в схеме называется orderDate (столбец
// в базе прежний, createdAt), общие помощники ввода src/lib/input.ts, memo(LeadCard),
// перезапуск обновлённого deploy.sh.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, action, check, db, login } from '../lib.mjs';

console.log('\n▶ 0.19.11: «Дата заявки» = orderDate, помощники ввода, memo карточки, deploy.sh');
{
  const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

  // --- 2.3: поле Prisma orderDate, столбец в базе прежний — данные не трогаются.
  const schema = src('prisma/schema.prisma');
  const orderModel = schema.slice(schema.indexOf('model Order {'), schema.indexOf('\n}', schema.indexOf('model Order {')));
  check('схема: «Дата заявки» — orderDate @map("createdAt"), индекс по ней', /orderDate\s+DateTime @default\(now\(\)\) @map\("createdAt"\)/.test(orderModel) && orderModel.includes('@@index([orderDate])') && !/^\s+createdAt\s/m.test(orderModel));
  const cols = (await db.query(`select column_name from information_schema.columns where table_name='Order' and column_name in ('createdAt','orderDate')`)).rows.map((x) => x.column_name);
  const idx = (await db.query(`select indexname from pg_indexes where tablename='Order' and indexname like '%createdAt%'`)).rows.map((x) => x.indexname);
  check('база: столбец "Order"."createdAt" и индекс на месте, столбца orderDate нет', cols.length === 1 && cols[0] === 'createdAt' && idx.includes('Order_createdAt_idx'), JSON.stringify({ cols, idx }));
  const migs = fs.readdirSync(path.join(ROOT, 'prisma/migrations')).filter((d) => !d.endsWith('.toml'));
  const touching = migs.filter((d) => /orderDate/.test(fs.readFileSync(path.join(ROOT, 'prisma/migrations', d, 'migration.sql'), 'utf8')));
  check('переименование — без миграции (ни одна миграция не трогает столбец; данные не меняются)', migs.includes('0_init') && touching.length === 0, touching.join(', '));

  const C = (await login('calls-a@detroid.ru', 'CallsPass123')).cookie;
  let r = await action('createLead', [{ company: 'ООО «Дата заявки»', phone: '+7 900 019-11-01' }], { cookie: C });
  const leadId = r.data?.lead?.id;
  r = await action('createOrder', [leadId, {
    status: 'NEW', createdAt: '2026-11-15', loadingStops: [{ city: 'Москва' }], unloadingStops: [{ city: 'Тула' }],
    loadingDate: null, unloadingDate: null, cargo: null, weightTons: null, volumeM3: null, vehicleType: null, clientRate: 1000, carrierRate: 800,
  }], { cookie: C, path: '/orders' });
  const order = r.data?.order;
  const dayInDb = async () => (await db.query(`select to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Yekaterinburg', 'YYYY-MM-DD') d from "Order" where id=$1`, [order?.id])).rows[0]?.d;
  check('новая заявка с «Датой заявки» — дата записана в базу', r.data?.ok === true && (await dayInDb()) === '2026-11-15' && order.createdAt?.startsWith('2026-11-1'), JSON.stringify(r.data).slice(0, 200));
  r = await action('setOrderCreatedAt', [order.id, '2026-11-20'], { cookie: C, path: `/orders/${order.number}` });
  check('правка «Даты заявки» — сохраняется', r.data?.ok === true && (await dayInDb()) === '2026-11-20', JSON.stringify(r.data).slice(0, 200));
  await action('deleteOrder', [order.id], { cookie: C, path: `/orders/${order.number}` });
  await action('deleteLead', [leadId], { cookie: C });

  // --- 1.3: InputError и очистка названий — один раз, в src/lib/input.ts.
  const actions = ['orders', 'cities', 'stages', 'tags', 'refusal'].map((f) => [f, src(`src/actions/${f}.ts`)]);
  check('InputError и cleanName — только в src/lib/input.ts (без копий в действиях)',
    src('src/lib/input.ts').includes('export class InputError') && src('src/lib/input.ts').includes('export function cleanName')
    && actions.every(([, s]) => !s.includes('class InputError') && !/function clean\w*Name\(/.test(s) && s.includes('from "@/lib/input"')));

  // --- 4.5: карточка лида в memo, обработчики доски постоянные.
  const card = src('src/components/kanban/lead-card.tsx');
  const board = src('src/components/kanban/kanban-board.tsx');
  check('карточка лида — memo, обработчики доски — useCallback', /export const LeadCard = memo\(function LeadCard/.test(card)
    && /const handleOpen = useCallback\(/.test(board) && /const handlePriority = useCallback\(/.test(board));

  // --- deploy.sh перезапускает себя, если git pull его обновил.
  const deploy = src('scripts/deploy.sh');
  check('deploy.sh: обновился при git pull — запускается новая версия (один раз)', deploy.includes('SELF_BEFORE="$(sha256sum "$SELF")"')
    && /exec env DEPLOY_REEXEC=1 BRANCH="\$\{BRANCH\}" bash "\$SELF"/.test(deploy) && deploy.indexOf('SELF_BEFORE=') < deploy.indexOf('git pull --ff-only'));
}
