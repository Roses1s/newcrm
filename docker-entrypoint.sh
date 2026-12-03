#!/bin/sh
# Запуск приложения в контейнере: права на том с файлами чаттера и переход
# от root к непривилегированному пользователю node. Аргумент — команда.
set -e

# Файлы, загруженные версиями, где приложение работало от root.
chown -R node:node /app/uploads

if command -v setpriv >/dev/null 2>&1; then
  exec env HOME=/home/node setpriv --reuid=node --regid=node --init-groups sh -c "$*"
fi
echo "⚠️  setpriv не найден — приложение запускается от root" >&2
exec sh -c "$*"
