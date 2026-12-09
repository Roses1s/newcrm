// Автотест, часть 18: 0.19.8: миграции Prisma.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, check, db } from '../lib.mjs';

// ===========================================================================
console.log('\n▶ 0.19.8: миграции Prisma вместо db push');
{
  const root = ROOT;
  const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
  const cmd = (read('Dockerfile').match(/^CMD .*$/m) ?? [''])[0];
  check('Dockerfile: при запуске — prisma/migrate-db.ts, без db push', cmd.includes('npx tsx prisma/migrate-db.ts && npm run start') && !cmd.includes('db push'), cmd);
  const init = read('prisma/migrations/0_init/migration.sql');
  check('начальная миграция 0_init: все таблицы и индексы 0.19.6, provider postgresql',
    /provider = "postgresql"/.test(read('prisma/migrations/migration_lock.toml'))
    && ['CREATE TABLE "Lead"', 'CREATE TABLE "Order"', 'CREATE TABLE "CityAlias"', '"Lead_phoneKey_idx"', '"Order_createdAt_idx"'].every((x) => init.includes(x)));
  const mig = read('prisma/migrate-db.ts');
  check('переход старой базы: сверка со снимком 0_init, resolve --applied, затем migrate deploy',
    ['prisma/baseline.prisma', '--exit-code', '"resolve", "--applied"', '"migrate", "deploy"', 'prisma/prepare-db.ts'].every((x) => mig.includes(x)));
  const tables = (await db.query(`select count(*)::int n from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and table_name <> '_prisma_migrations'`)).rows[0].n;
  check('база стенда собрана из миграций: 16 таблиц, как в схеме', tables === (read('prisma/schema.prisma').match(/^model /gm) ?? []).length, String(tables));
}
