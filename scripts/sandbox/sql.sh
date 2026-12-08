#!/bin/bash
# Один SQL-запрос к базе стенда: bash scripts/sandbox/sql.sh 'select email, role from "User"'
source "$(dirname "$0")/env.sh"
cd "$CRM_SANDBOX" && node q.mjs "$1"
