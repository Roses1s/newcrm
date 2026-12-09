#!/bin/sh
# Запуск приложения в контейнере: права на том с файлами чаттера и переход
# от root к непривилегированному пользователю node. Аргумент — команда.
set -e

# Файлы, загруженные версиями, где приложение работало от root. С 0.19.10 —
# только файлы, у которых владелец не node (раньше chown -R обходил все файлы
# при каждом запуске; с ростом числа файлов запуск замедлялся).
find /app/uploads \( ! -user node -o ! -group node \) -exec chown node:node {} +

if command -v setpriv >/dev/null 2>&1; then
  exec env HOME=/home/node setpriv --reuid=node --regid=node --init-groups sh -c "$*"
fi
echo "⚠️  setpriv не найден — приложение запускается от root" >&2
exec sh -c "$*"
