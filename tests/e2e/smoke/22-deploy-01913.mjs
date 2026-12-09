// Автотест, часть 22: 0.19.13 — deploy.sh чистит кэш сборки Docker старше недели.
// Запуск — tests/e2e/smoke.mjs (части выполняются по порядку и зависят от предыдущих).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, check } from '../lib.mjs';

console.log('\n▶ 0.19.13: чистка кэша сборки в deploy.sh');
{
  const deploy = fs.readFileSync(path.join(ROOT, 'scripts/deploy.sh'), 'utf8');
  const ok = deploy.indexOf('✅ Приложение обновлено и отвечает');
  const prune = deploy.indexOf('docker builder prune -f --filter until=168h');
  check('deploy.sh: после успешного обновления — чистка кэша сборки старше недели', ok > 0 && prune > ok && deploy.indexOf('exit 0', ok) > prune);
  check('…ошибка чистки не роняет обновление (|| true)', /docker builder prune -f --filter until=168h 2>\/dev\/null \| tail -n 1 \|\| true/.test(deploy));
}
