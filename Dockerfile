# ---------------------------------------------------------------------------
# Dockerfile для продакшн-запуска CRM «Детроид» (Next.js + Prisma)
# ---------------------------------------------------------------------------
FROM node:20-slim AS base
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Зависимости: ставим ВКЛЮЧАЯ devDependencies — они нужны для сборки
# (typescript, tailwind, postcss); после сборки dev-пакеты удаляются.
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
# В образ — только зависимости для запуска (prisma CLI и tsx — в dependencies:
# нужны при старте контейнера). Сгенерированный клиент .prisma остаётся.
RUN npm prune --omit=dev

FROM base AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

# Код и зависимости принадлежат root (только чтение для приложения);
# пользователю node доступны на запись только кэш Next.js и папка файлов.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.mjs ./next.config.mjs
COPY --from=builder /app/docker-entrypoint.sh ./docker-entrypoint.sh
RUN mkdir -p /app/uploads && chown node:node /app/uploads

EXPOSE 3000

# docker-entrypoint.sh передаёт папку файлов пользователю node и запускает
# команду от его имени (не от root). Команда:
#   1) prisma/prepare-db.ts — явные изменения схемы, которые `db push` сам
#      не делает (удаление устаревших колонок, смена типа; одна транзакция);
#   2) prisma db push без --accept-data-loss — если изменение грозит потерей
#      данных, контейнер не стартует, данные не пострадают;
#   3) запуск приложения.
CMD ["sh", "/app/docker-entrypoint.sh", "npx tsx prisma/prepare-db.ts && npx prisma db push --skip-generate && npm run start"]
