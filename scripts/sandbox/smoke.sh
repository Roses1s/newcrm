#!/bin/bash
# Автотест (tests/e2e/smoke.mjs) на стенде. По умолчанию сначала сбрасывает базу —
# тест меняет данные (в т. ч. пароль админа). Без сброса: smoke.sh --no-reset.
# Сайт должен быть запущен (app.sh) из свежей сборки. Полный лог — $CRM_SANDBOX/smoke.log.
set -e
source "$(dirname "$0")/env.sh"
[ "$1" = "--no-reset" ] || bash "$SB_SCRIPTS/reset-db.sh"
# Тест — из репозитория (0.19.9: smoke.mjs + lib.mjs + части в smoke/).
E2E="$CRM_SANDBOX/app/tests/e2e"
cp "$REPO"/tests/e2e/*.mjs "$E2E/"
rm -rf "$E2E/smoke" && cp -r "$REPO/tests/e2e/smoke" "$E2E/smoke"
cd "$CRM_SANDBOX/app/tests/e2e"
set +e
E2E_BASE_URL="http://127.0.0.1:$CRM_APP_PORT" DATABASE_URL="$DB_URL" E2E_APP_LOG="$CRM_SANDBOX/app.log" \
  E2E_DADATA_PORT="$CRM_DADATA_PORT" E2E_DADATA_KEY="$DADATA_KEY_SB" node smoke.mjs > "$CRM_SANDBOX/smoke.log" 2>&1
set -e
grep -B1 -A2 "^  ❌" "$CRM_SANDBOX/smoke.log" | cut -c1-600 | head -60 || true
tail -1 "$CRM_SANDBOX/smoke.log"
