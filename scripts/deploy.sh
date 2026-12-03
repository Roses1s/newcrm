#!/usr/bin/env bash
# =============================================================================
# deploy.sh — обновление CRM «Детройд» на сервере после новых коммитов.
# Запуск (от пользователя crm):  ~/newcrm/scripts/deploy.sh
# Данные БД сохраняются (volume pgdata), seed НЕ выполняется.
# =============================================================================
set -euo pipefail
# Скрипт никогда не читает ввод с клавиатуры: на новых версиях Docker
# `docker compose exec` иначе может зависнуть в ожидании stdin.
exec < /dev/null
cd "$(dirname "$0")/.."

BRANCH="${BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
echo "==> git pull (${BRANCH})"
git fetch origin
git checkout "${BRANCH}"
git pull --ff-only origin "${BRANCH}"

echo "==> Пересборка и перезапуск"
docker compose up -d --build

echo "==> Ожидание готовности..."
for i in $(seq 1 60); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/login; then
    echo "✅ Приложение обновлено и отвечает"
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 5
done
echo "!! Приложение не отвечает. Логи:" >&2
docker compose logs --tail=80 app >&2
exit 1
