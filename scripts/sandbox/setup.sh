#!/bin/bash
# Разовая подготовка стенда (в каждой новой сессии песочницы): ставит встроенный
# Postgres и вспомогательные пакеты в $CRM_SANDBOX. Повторный запуск безопасен.
set -e
source "$(dirname "$0")/env.sh"
mkdir -p "$CRM_SANDBOX/fake" "$CRM_SANDBOX/push" "$CRM_SANDBOX/app"
: > "$CRM_SANDBOX/fake/qe.so.node"
: > "$CRM_SANDBOX/fake/se" && chmod +x "$CRM_SANDBOX/fake/se"

# 1) Корень стенда: Postgres из npm, pg (для автотеста и SQL), адаптер Prisma 5 (как в приложении).
cd "$CRM_SANDBOX"
[ -f package.json ] || echo '{ "name": "crm-sandbox", "private": true }' > package.json
if [ ! -d node_modules/embedded-postgres ] || [ ! -d node_modules/@prisma/adapter-pg ]; then
  echo "==> npm: embedded-postgres, pg, @prisma/adapter-pg@5.22.0"
  npm install --no-audit --no-fund --silent embedded-postgres@19.0.0-beta.20 pg@8.23.1 @prisma/adapter-pg@5.22.0
fi

# 2) Prisma 6 с драйвером pg — для `migrate diff` (SQL схемы) без бинарного движка схемы.
cd "$CRM_SANDBOX/push"
[ -f package.json ] || echo '{ "name": "crm-sandbox-push", "private": true }' > package.json
if [ ! -d node_modules/prisma ]; then
  echo "==> npm: prisma@6.19.3 (только для SQL схемы)"
  npm install --no-audit --no-fund --silent prisma@6.19.3 @prisma/adapter-pg@6.19.3 pg@8.23.1
fi
cat > prisma.config.ts <<CFG
import { defineConfig } from "prisma/config";
import { PrismaPg } from "@prisma/adapter-pg";
export default defineConfig({
  experimental: { adapter: true },
  schema: "./schema.prisma",
  engine: "js",
  async adapter() {
    return new PrismaPg({ connectionString: "postgresql://crm_user:crm_password@127.0.0.1:${CRM_PG_PORT}/crmdetroid" });
  },
});
CFG
cp "$SB_SCRIPTS/start-pg.mjs" "$SB_SCRIPTS/q.mjs" "$CRM_SANDBOX/"

# 3) Зависимости самого репозитория — для tsc и unit-тестов (node_modules не
#    сохраняется между сессиями). Без `prisma generate` tsc падает на типах Prisma;
#    движки скачать нельзя, поэтому генерация — с пустыми «движками».
cd "$REPO"
LOCK_SUM="$(sha256sum package-lock.json | cut -c1-64)"
if [ ! -d node_modules ] || [ "$(cat "$CRM_SANDBOX/repo-lock-sum" 2>/dev/null)" != "$LOCK_SUM" ]; then
  echo "==> npm ci в репозитории (для tsc и unit-тестов)"
  npm ci --no-audit --no-fund --silent
  echo "$LOCK_SUM" > "$CRM_SANDBOX/repo-lock-sum"
fi
# После npm ci там лежит заглушка без schema.prisma; заново — и при изменении схемы.
SCHEMA_SUM="$(sha256sum prisma/schema.prisma | cut -c1-64)"
if [ ! -f node_modules/.prisma/client/schema.prisma ] || [ "$(cat "$CRM_SANDBOX/repo-schema-sum" 2>/dev/null)" != "$SCHEMA_SUM" ]; then
  echo "==> prisma generate в репозитории"
  env $FAKE_ENGINES npx prisma generate > "$CRM_SANDBOX/repo-generate.log" 2>&1 \
    || { tail -20 "$CRM_SANDBOX/repo-generate.log"; exit 1; }
  echo "$SCHEMA_SUM" > "$CRM_SANDBOX/repo-schema-sum"
fi
echo "setup-ok: $CRM_SANDBOX"
