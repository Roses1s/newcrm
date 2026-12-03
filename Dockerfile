# ---------------------------------------------------------------------------
# Dockerfile для продакшн-запуска CRM «Детройд» (Next.js + Prisma)
# ---------------------------------------------------------------------------
FROM node:20-slim AS base
ENV NODE_ENV=production
WORKDIR /app

# Устанавливаем системные зависимости (нужны Prisma и некоторым нативным модулям)
FROM base AS deps
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json* ./
RUN npm ci
# Генерируем Prisma-клиент и скачиваем движок БД (нужен интернет при сборке)
COPY prisma ./prisma
RUN npx prisma generate

FROM deps AS builder
COPY . .
RUN npm run build

FROM base AS runner
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

# Готовый node_modules (со всеми зависимостями и движком Prisma) из builder
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.mjs ./next.config.mjs

EXPOSE 3000

# Создаём схему в БД (db push — без истории миграций, достаточно для Этапа 1)
# и запускаем приложение.
CMD ["sh", "-c", "npx prisma db push --accept-data-loss && npm run start"]
