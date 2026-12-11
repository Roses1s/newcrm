// E2E-проверка CRM поверх HTTP: реальный Next.js (`next start`) + реальный PostgreSQL.
//
// ⚠️ ТОЛЬКО для локальной/тестовой базы со свежим сидом (npm run db:seed):
// тест меняет пароли и имена, создаёт и отключает пользователей.
//
// Запуск (из корня репозитория, после `npm run build` и `npm run start`):
//   cd tests/e2e && npm install
//   E2E_BASE_URL=http://127.0.0.1:3000 DATABASE_URL=postgresql://... node smoke.mjs
//
// С 0.19.9 тест разбит на части: tests/e2e/lib.mjs — общая часть и помощники,
// tests/e2e/smoke/NN-*.mjs — разделы. Части выполняются строго по порядку:
// они продолжают общий сценарий (пароли, пользователи, удалённый manager1…).
import { db, failed, passed } from './lib.mjs';

const PARTS = [
  '01-auth-users',
  '02-orders-clients',
  '03-lead-page',
  '04-stages',
  '05-managers',
  '06-security',
  '07-feed',
  '08-order-draft',
  '09-calls',
  '10-analytics',
  '11-carriers',
  '12-cities',
  '13-dadata',
  '14-refusal',
  '15-plan',
  '16-security-0195',
  '17-perf-0196',
  '18-migrations-0198',
  '19-security-01910', '20-code-01911', '21-ui-01912', '22-deploy-01913', '23-time-01914', '24-chatter-edit-01915', '25-chatter-files-01916',
];
for (const part of PARTS) await import(`./smoke/${part}.mjs`);

console.log(`\nИтого: ${passed} ✅  ${failed} ❌`);
await db.end();
process.exit(failed ? 1 : 0);
