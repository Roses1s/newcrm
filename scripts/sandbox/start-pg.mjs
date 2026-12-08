// Встроенный Postgres для стенда (копируется в $CRM_SANDBOX скриптом setup.sh).
// Запуск — через start_process: bash scripts/sandbox/pg.sh. Работает, пока жив процесс.
import fs from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'pgdata');
const port = Number(process.env.CRM_PG_PORT ?? 5433);
const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'crm_user', password: 'crm_password', port, persistent: true });
if (!fs.existsSync(path.join(dir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
try {
  await pg.createDatabase('crmdetroid');
} catch {
  // база уже есть
}
console.log(`PG READY on ${port}`);
setInterval(() => {}, 1 << 30);
