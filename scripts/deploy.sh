#!/usr/bin/env bash
# =============================================================================
# deploy.sh — обновление CRM «Детроид» на сервере после новых коммитов.
# Запуск (от пользователя crm):  ~/newcrm/scripts/deploy.sh
# Перед обновлением делается резервная копия БД в ~/newcrm/backups/
# (хранятся 10 последних). Данные БД сохраняются (volume pgdata), seed НЕ
# выполняется.
# =============================================================================
set -euo pipefail
# Скрипт никогда не читает ввод с клавиатуры: на новых версиях Docker
# `docker compose exec` иначе может зависнуть в ожидании stdin.
exec < /dev/null
cd "$(dirname "$0")/.."

# Обязательные переменные (без них docker compose не запустится).
for var in DB_PASSWORD JWT_SECRET; do
  if ! grep -qE "^${var}=.+" .env 2>/dev/null; then
    echo "!! В файле .env нет ${var}. Добавьте его и запустите снова." >&2
    exit 1
  fi
done

BRANCH="${BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
echo "==> git pull (${BRANCH})"
git fetch origin
git checkout "${BRANCH}"
git pull --ff-only origin "${BRANCH}"

echo "==> Резервная копия БД"
mkdir -p backups
if docker compose ps --status running --services 2>/dev/null | grep -qx db; then
  BACKUP="backups/db-$(date +%Y%m%d-%H%M%S).sql.gz"
  if docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "${BACKUP}"; then
    echo "    ${BACKUP} ($(du -h "${BACKUP}" | cut -f1))"
    # Оставляем 10 последних копий.
    ls -1t backups/db-*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f
  else
    rm -f "${BACKUP}"
    echo "!! Не удалось сделать резервную копию — обновление остановлено." >&2
    exit 1
  fi
else
  echo "    БД ещё не запущена — копия не нужна"
fi

echo "==> Пересборка и перезапуск"
docker compose up -d --build

echo "==> Ожидание готовности..."
for i in $(seq 1 60); do
  if curl -fs -o /dev/null http://127.0.0.1:3000/login; then
    echo "✅ Приложение обновлено и отвечает"
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 5
done
echo "!! Приложение не отвечает. Логи:" >&2
docker compose logs --tail=80 app >&2
exit 1
