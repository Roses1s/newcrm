#!/usr/bin/env bash
# =============================================================================
# set-password.sh — смена пароля пользователя CRM из консоли сервера
# (например, если администратор забыл свой пароль).
#
# Запуск на сервере (из папки проекта):
#   ./scripts/set-password.sh admin@detroid.ru
# Пароль скрипт спросит сам (ввод не отображается и не попадает в историю
# команд). Все сессии пользователя после смены завершаются.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "Использование: $0 <email>" >&2
  exit 1
fi

if [ $# -eq 2 ]; then
  # Старый способ (пароль в команде) — работает, но пароль остаётся в истории.
  echo "⚠️  Пароль в командной строке сохраняется в истории. Лучше: $0 $1" >&2
  NEW_PASSWORD="$2"
else
  read -r -s -p "Новый пароль: " NEW_PASSWORD < /dev/tty; echo
  read -r -s -p "Повторите пароль: " NEW_PASSWORD2 < /dev/tty; echo
  if [ "${NEW_PASSWORD}" != "${NEW_PASSWORD2}" ]; then
    echo "Пароли не совпадают" >&2
    exit 1
  fi
fi

if [ "${#NEW_PASSWORD}" -lt 8 ]; then
  echo "Пароль должен быть не короче 8 символов" >&2
  exit 1
fi
# bcrypt учитывает только первые 72 байта (русская буква — 2 байта).
if [ "$(printf %s "${NEW_PASSWORD}" | wc -c)" -gt 72 ]; then
  echo "Пароль слишком длинный (максимум 72 латинских символа или 36 русских букв)" >&2
  exit 1
fi

# Дальше скрипт не читает ввод с клавиатуры: на новых версиях Docker
# `docker compose exec` иначе может зависнуть в ожидании stdin.
exec < /dev/null
export NEW_PASSWORD

# Email и пароль передаём через переменные окружения — без проблем с кавычками.
docker compose exec -T -e TARGET_EMAIL="$1" -e NEW_PASSWORD app node -e '
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const prisma = new PrismaClient();
(async () => {
  const email = process.env.TARGET_EMAIL.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(process.env.NEW_PASSWORD, 12);
  const r = await prisma.user.updateMany({ where: { email }, data: { passwordHash, sessionVersion: { increment: 1 } } });
  if (r.count === 0) { console.error("Пользователь не найден: " + email); process.exit(2); }
  console.log("✅ Пароль обновлён для " + email);
})().catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
'
