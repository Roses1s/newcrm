#!/usr/bin/env bash
# =============================================================================
# deploy.sh — обновление CRM «Детроид» на сервере после новых коммитов.
# Запуск (от пользователя crm):  ~/newcrm/scripts/deploy.sh
# Перед обновлением делается резервная копия БД в ~/newcrm/backups/
# (хранятся 10 последних) и, с 0.19.10, копия файлов чаттера — том uploads
# (хранятся 5 последних). Данные БД сохраняются (volume pgdata), seed НЕ
# выполняется. После успешного обновления удаляются старые образы и кэш сборки
# Docker старше недели (0.19.13).
# =============================================================================
set -euo pipefail
# Скрипт никогда не читает ввод с клавиатуры: на новых версиях Docker
# `docker compose exec` иначе может зависнуть в ожидании stdin.
exec < /dev/null
SELF="$(readlink -f "$0")"
cd "$(dirname "$SELF")/.."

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
SELF_BEFORE="$(sha256sum "$SELF")"
git pull --ff-only origin "${BRANCH}"

# Если git pull обновил сам deploy.sh — запускаем его заново, уже новую версию
# (0.19.11). Иначе bash дочитывает старый файл и новые шаги срабатывают только
# со следующего запуска. Повторный запуск git pull ничего не скачивает.
if [ -z "${DEPLOY_REEXEC:-}" ] && [ "$(sha256sum "$SELF")" != "$SELF_BEFORE" ]; then
  echo "==> deploy.sh обновился — запускаю новую версию"
  exec env DEPLOY_REEXEC=1 BRANCH="${BRANCH}" bash "$SELF" "$@"
fi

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

echo "==> Резервная копия файлов чаттера"
if docker compose ps --status running --services 2>/dev/null | grep -qx app; then
  UPLOADS_BACKUP="backups/uploads-$(date +%Y%m%d-%H%M%S).tar.gz"
  if docker compose exec -T app tar -C /app/uploads -czf - . > "${UPLOADS_BACKUP}"; then
    echo "    ${UPLOADS_BACKUP} ($(du -h "${UPLOADS_BACKUP}" | cut -f1))"
    # Оставляем 5 последних копий.
    ls -1t backups/uploads-*.tar.gz 2>/dev/null | tail -n +6 | xargs -r rm -f
  else
    # Обновление файлы не меняет — без копии продолжаем, но предупреждаем.
    rm -f "${UPLOADS_BACKUP}"
    echo "!! Не удалось сделать копию файлов чаттера — продолжаю без неё." >&2
  fi
else
  echo "    Приложение ещё не запущено — копия не нужна"
fi

echo "==> Пересборка и перезапуск"
docker compose up -d --build

echo "==> Ожидание готовности..."
for i in $(seq 1 60); do
  if curl -fs -o /dev/null http://127.0.0.1:3000/login; then
    echo "✅ Приложение обновлено и отвечает"
    docker image prune -f >/dev/null
    # Кэш сборки Docker растёт с каждым обновлением (до 0.19.13 за пару месяцев
    # набралось ~7,5 ГБ). Удаляем кэш, не использованный больше недели: свежий
    # остаётся, обновления собираются быстро. Ошибка чистки обновление не портит.
    FREED="$(docker builder prune -f --filter until=168h 2>/dev/null | tail -n 1 || true)"
    if [ -n "${FREED}" ]; then
      echo "    Кэш сборки старше недели удалён (${FREED//$'\t'/ })"
    else
      echo "    Кэш сборки: чистка не удалась — не страшно, сайт обновлён"
    fi
    exit 0
  fi
  sleep 5
done
echo "!! Приложение не отвечает. Логи:" >&2
docker compose logs --tail=80 app >&2
exit 1
