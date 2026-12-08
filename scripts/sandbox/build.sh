#!/bin/bash
# Сборка сайта для стенда: копия репозитория → $CRM_SANDBOX/app → prisma generate
# (wasm-движок) → next build. Перед сборкой останавливает сайт стенда (процесс
# start_process после этого завершится — после «build-ok» запустите app.sh заново).
# ВАЖНО: не запускать сайт (app.sh) параллельно со сборкой — дождитесь «build-ok».
set -e
source "$(dirname "$0")/env.sh"
APP="$CRM_SANDBOX/app"
[ -d "$CRM_SANDBOX/node_modules/embedded-postgres" ] || { echo "Сначала: bash scripts/sandbox/setup.sh"; exit 1; }

# Остановить сайт, запущенный из ЭТОЙ копии (другие процессы Next не трогаем).
for pid in $(pgrep -f "next-server" || true); do
  [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$APP" ] && kill "$pid" || true
done

# 1) Свежая копия исходников (без node_modules, .next, .git, uploads).
rm -rf "$APP/src" "$APP/public" "$APP/prisma" "$APP/tests" "$APP/scripts" "$APP/docs"
tar -C "$REPO" --exclude=./node_modules --exclude=./.next --exclude=./.git --exclude=./uploads \
  --exclude=./tests/e2e/node_modules --exclude=./backups -cf - . | tar -C "$APP" -xf -

# 2) Зависимости — заново, только если поменялся package-lock.json.
cd "$APP"
LOCK_SUM="$(sha256sum package-lock.json | cut -c1-64)"
if [ ! -d node_modules ] || [ "$(cat .lock-sum 2>/dev/null)" != "$LOCK_SUM" ]; then
  echo "==> npm ci (несколько минут)"
  npm ci --no-audit --no-fund --silent
  echo "$LOCK_SUM" > .lock-sum
fi

# 3) Prisma Client для wasm-движка: превью-флаг driverAdapters только в копии схемы.
grep -q 'previewFeatures' prisma/schema.prisma || \
  sed -i 's/provider = "prisma-client-js"/provider = "prisma-client-js"\n  previewFeatures = ["driverAdapters"]/' prisma/schema.prisma
echo "==> prisma generate"
env $FAKE_ENGINES npx prisma generate > "$CRM_SANDBOX/generate.log" 2>&1 || { tail -20 "$CRM_SANDBOX/generate.log"; exit 1; }
cp "$SB_SCRIPTS/prisma-wasm/default.js" "$SB_SCRIPTS/prisma-wasm/index.js" "$SB_SCRIPTS/prisma-wasm/wasm-worker-loader.mjs" node_modules/.prisma/client/

# 4) Сборка.
echo "==> next build (2–3 минуты)"
npx next build > "$CRM_SANDBOX/build.log" 2>&1 || { grep -iE "error|failed" -A5 "$CRM_SANDBOX/build.log" | head -40; exit 1; }
echo "build-ok"
