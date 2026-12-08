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
echo "setup-ok: $CRM_SANDBOX"
