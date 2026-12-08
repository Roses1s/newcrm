#!/bin/bash
# Запуск встроенного Postgres (долгий процесс — только через start_process).
source "$(dirname "$0")/env.sh"
cd "$CRM_SANDBOX" && exec node start-pg.mjs
