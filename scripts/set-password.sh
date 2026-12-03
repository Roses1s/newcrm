#!/usr/bin/env bash
# =============================================================================
# set-password.sh — смена пароля пользователя CRM (пока нет экрана в UI).
#
# Запуск на сервере (от пользователя crm):
#   ~/newcrm/scripts/set-password.sh admin@detroid.ru 'НовыйСложныйПароль'
# =============================================================================
set -euo pipefail
# Скрипт никогда не читает ввод с клавиатуры: на новых версиях Docker
# `docker compose exec` иначе может зависнуть в ожидании stdin.
exec < /dev/null
cd "$(dirname "$0")/.."

if [ $# -ne 2 ]; then
  echo "Использование: $0 <email> <новый_пароль>" >&2
  exit 1
fi
if [ "${#2}" -lt 8 ]; then
  echo "Пароль должен быть не короче 8 символов" >&2
  exit 1
fi

# Email и пароль передаём через переменные окружения — без проблем с кавычками.
docker compose exec -T -e TARGET_EMAIL="$1" -e NEW_PASSWORD="$2" app node -e '
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const prisma = new PrismaClient();
(async () => {
  const email = process.env.TARGET_EMAIL.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(process.env.NEW_PASSWORD, 10);
  const r = await prisma.user.updateMany({ where: { email }, data: { passwordHash, sessionVersion: { increment: 1 } } });
  if (r.count === 0) { console.error("Пользователь не найден: " + email); process.exit(2); }
  console.log("✅ Пароль обновлён для " + email);
})().catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
'
