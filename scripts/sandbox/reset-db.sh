#!/bin/bash
# Чистая база стенда: база заново → таблицы по prisma/schema.prisma → prepare-db → seed.
# Нужен запущенный Postgres (pg.sh) и собранная копия (build.sh). Сайт можно не останавливать.
#
# Почему не `db push`, как на сервере: из песочницы не скачать бинарный движок
# схемы Prisma, а его wasm-замена падает при чтении базы («Column type 'name'
# could not be deserialized»). Поэтому таблицы создаются SQL-скриптом из
# `prisma migrate diff --from-empty` — это та же схема, что `db push` создал бы
# на пустой базе, а читать базу для него не нужно. Переход старой базы на новую
# схему (как при выкатке) этот стенд не проверяет — см. docs/DEV-SANDBOX.md.
set -e
source "$(dirname "$0")/env.sh"
APP="$CRM_SANDBOX/app"
PUSH="$CRM_SANDBOX/push"
cp "$REPO/scripts/sandbox/q.mjs" "$CRM_SANDBOX/q.mjs"
# Схема — из репозитория (в копии $APP добавлен флаг driverAdapters для wasm-движка).
cp "$REPO/prisma/schema.prisma" "$PUSH/schema.prisma"

cd "$CRM_SANDBOX" && DB_URL="$DB_URL" node q.mjs --recreate > /dev/null
cd "$PUSH"
env $FAKE_ENGINES DATABASE_URL="${DB_URL%%\?*}" timeout 180 npx prisma migrate diff --from-empty \
  --to-schema-datamodel schema.prisma --script > "$CRM_SANDBOX/init.sql" 2> "$CRM_SANDBOX/push.log" \
  || { tail -20 "$CRM_SANDBOX/push.log"; exit 1; }
cd "$CRM_SANDBOX" && DB_URL="$DB_URL" node q.mjs -f init.sql > /dev/null

cd "$APP" && rm -rf uploads
DATABASE_URL="$DB_URL" timeout 180 npx tsx prisma/prepare-db.ts > "$CRM_SANDBOX/prepare.log" 2>&1 || { tail -20 "$CRM_SANDBOX/prepare.log"; exit 1; }
DATABASE_URL="$DB_URL" timeout 180 npx tsx prisma/seed.ts > "$CRM_SANDBOX/seed.log" 2>&1 || { tail -20 "$CRM_SANDBOX/seed.log"; exit 1; }
echo "reset-ok"
