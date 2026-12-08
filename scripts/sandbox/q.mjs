// SQL к базе стенда (копируется в $CRM_SANDBOX скриптом setup.sh; обёртка — scripts/sandbox/sql.sh).
//   node q.mjs 'select ...'     — запрос, результат таблицей;
//   node q.mjs -f file.sql      — выполнить файл;
//   node q.mjs --recreate       — удалить и заново создать базу crmdetroid.
import fs from 'node:fs';
import pg from 'pg';

const url = (process.env.DB_URL ?? 'postgresql://crm_user:crm_password@127.0.0.1:5433/crmdetroid').replace(/\?.*$/, '');
const [, , arg, file] = process.argv;

if (arg === '--recreate') {
  const c = new pg.Client({ connectionString: url.replace(/\/[^/]*$/, '/postgres') });
  await c.connect();
  await c.query('DROP DATABASE IF EXISTS crmdetroid WITH (FORCE)');
  await c.query('CREATE DATABASE crmdetroid');
  await c.end();
  console.log('recreated crmdetroid');
} else {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const r = await c.query(arg === '-f' ? fs.readFileSync(file, 'utf8') : arg);
  const last = Array.isArray(r) ? r[r.length - 1] : r;
  if (Array.isArray(last.rows) && last.rows.length) console.table(last.rows);
  else console.log(last.command ?? 'ok', last.rowCount ?? '');
  await c.end();
}
