# ---------------------------------------------------------------------------
# Dockerfile для продакшн-запуска CRM «Детроид» (Next.js + Prisma)
# ---------------------------------------------------------------------------
FROM node:20-slim AS base
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Зависимости: ставим ВКЛЮЧАЯ devDependencies — они нужны для сборки
# (typescript, tailwind, postcss) и для prisma CLI / tsx (db push, seed).
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --include=dev
# Генерируем Prisma-клиент и скачиваем движок БД (нужен интернет при сборке)
COPY prisma ./prisma
RUN npx prisma generate

FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Проверка типов seed-скрипта (next build проверяет только src/)
RUN npx tsc --noEmit -p prisma/tsconfig.json
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.mjs ./next.config.mjs

EXPOSE 3000

# Синхронизируем схему БД (без --accept-data-loss: если изменение схемы
# грозит потерей данных — контейнер не стартует, данные не пострадают)
# переносим данные этапов (prisma/migrate-stages.ts, повторно безопасно)
# и запускаем приложение.
CMD ["sh", "-c", "npx prisma db push --skip-generate && npx tsx prisma/migrate-stages.ts && npm run start"]
