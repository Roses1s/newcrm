#!/bin/bash
# Новая миграция Prisma (0.19.8) в песочнице, где `prisma migrate dev` не работает
# (нет бинарного движка схемы). Использование — ПОСЛЕ правки prisma/schema.prisma:
#   bash scripts/sandbox/new-migration.sh <имя_латиницей> [git-ref, по умолчанию HEAD]
# Создаёт prisma/migrations/<ГГГГММДДччммсс>_<имя>/migration.sql — SQL от схемы
# в <git-ref> (она совпадает с миграциями: это проверяет GitHub Actions) к текущей
# prisma/schema.prisma. Файл ПРОСМОТРЕТЬ: переименование поля Prisma видит как
# «удалить + добавить» (потеря данных) — такие места переписать вручную
# (ALTER TABLE … RENAME COLUMN), перенос данных дописать в тот же файл.
# Уже применённые на сервере миграции не менять никогда — только новые.
set -e
source "$(dirname "$0")/env.sh"
NAME="$1"; REF="${2:-HEAD}"
[[ "$NAME" =~ ^[a-z0-9_]+$ ]] || { echo "Имя: латиница в нижнем регистре, цифры, _"; exit 1; }
PUSH="$CRM_SANDBOX/push"
git -C "$REPO" show "$REF:prisma/schema.prisma" > "$PUSH/from.prisma"
cp "$REPO/prisma/schema.prisma" "$PUSH/to.prisma"
cd "$PUSH"
SQL="$(env $FAKE_ENGINES DATABASE_URL="${DB_URL%%\?*}" timeout 180 npx prisma migrate diff \
  --from-schema-datamodel from.prisma --to-schema-datamodel to.prisma --script 2>"$CRM_SANDBOX/new-migration.log")" \
  || { tail -20 "$CRM_SANDBOX/new-migration.log"; exit 1; }
if ! grep -qv '^\s*\(--.*\)\?$' <<< "$SQL"; then echo "Схема не изменилась — миграция не нужна."; exit 0; fi
DIR="$REPO/prisma/migrations/$(date -u +%Y%m%d%H%M%S)_$NAME"
mkdir -p "$DIR"
printf '%s\n' "$SQL" > "$DIR/migration.sql"
echo "Создано: ${DIR#$REPO/}/migration.sql"
echo "----"; cat "$DIR/migration.sql"
