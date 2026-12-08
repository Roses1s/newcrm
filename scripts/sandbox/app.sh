#!/bin/bash
# Запуск собранного сайта (долгий процесс — только через start_process, ПОСЛЕ build.sh).
source "$(dirname "$0")/env.sh"
cd "$CRM_SANDBOX/app" && exec env DATABASE_URL="$DB_URL" JWT_SECRET="$JWT_SECRET_SB" NODE_ENV=production \
  PORT="$CRM_APP_PORT" HOSTNAME=0.0.0.0 npx next start
