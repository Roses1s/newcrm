#!/bin/bash
# Запуск собранного сайта (долгий процесс — только через start_process, ПОСЛЕ build.sh).
# DaData — имитация на 127.0.0.1:$CRM_DADATA_PORT: её поднимает сам автотест
# (tests/e2e/smoke.mjs); без неё подсказок DaData просто нет.
# Лог сайта дублируется в $CRM_SANDBOX/app.log — автотест читает из него журнал
# удалений (строки «AUDIT:», 0.19.10; smoke.sh передаёт E2E_APP_LOG).
source "$(dirname "$0")/env.sh"
: > "$CRM_SANDBOX/app.log"
cd "$CRM_SANDBOX/app" && env DATABASE_URL="$DB_URL" JWT_SECRET="$JWT_SECRET_SB" NODE_ENV=production \
  DADATA_API_KEY="$DADATA_KEY_SB" DADATA_SUGGEST_URL="http://127.0.0.1:$CRM_DADATA_PORT/suggest" \
  PORT="$CRM_APP_PORT" HOSTNAME=0.0.0.0 npx next start 2>&1 | tee -a "$CRM_SANDBOX/app.log"
