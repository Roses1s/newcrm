#!/bin/bash
# Чистая база стенда: база заново → миграции prisma/migrations → prepare-db → seed.
# Нужен запущенный Postgres (pg.sh) и собранная копия (build.sh). Сайт можно не останавливать.
#
# Почему не `prisma migrate deploy`, как на сервере (0.19.8): из песочницы не
# скачать бинарный движок схемы Prisma, а его wasm-замена не читает базу. Поэтому
# SQL миграций выполняется по порядку напрямую — тот же SQL, что применил бы
# migrate deploy. Сверить базу со схемой здесь нечем (это тоже требует движка);
# забытую миграцию покажет автотест (клиент Prisma — по schema.prisma) и точно —
# GitHub Actions: migrate deploy, сверка «миграции = схема» и переход старой
# базы на миграции (.github/workflows/check.yml). Новая миграция —
# scripts/sandbox/new-migration.sh.
set -e
source "$(dirname "$0")/env.sh"
APP="$CRM_SANDBOX/app"
cp "$REPO/scripts/sandbox/q.mjs" "$CRM_SANDBOX/q.mjs"

cd "$CRM_SANDBOX" && DB_URL="$DB_URL" node q.mjs --recreate > /dev/null
# Миграции по порядку имён папок (как migrate deploy).
for f in $(ls -d "$REPO"/prisma/migrations/*/ | sort); do
  DB_URL="$DB_URL" node q.mjs -f "${f}migration.sql" > /dev/null \
    || { echo "Ошибка миграции: $f"; exit 1; }
done

cd "$APP" && rm -rf uploads
DATABASE_URL="$DB_URL" timeout 180 npx tsx prisma/prepare-db.ts > "$CRM_SANDBOX/prepare.log" 2>&1 || { tail -20 "$CRM_SANDBOX/prepare.log"; exit 1; }
DATABASE_URL="$DB_URL" timeout 180 npx tsx prisma/seed.ts > "$CRM_SANDBOX/seed.log" 2>&1 || { tail -20 "$CRM_SANDBOX/seed.log"; exit 1; }
echo "reset-ok"
