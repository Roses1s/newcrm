import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function getClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.prisma;
}

/**
 * Ленивая обёртка над PrismaClient.
 *
 * Клиент создаётся только при первом обращении к свойству
 * (prisma.lead, prisma.user, prisma.$transaction …). Это позволяет собирать
 * проект (next build) без поднятой БД и без загруженного движка Prisma, а на
 * работающем сервере клиент инициализируется при первом же запросе к БД.
 */
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getClient();
        const value = (client as unknown as Record<string | symbol, unknown>)[prop];
    return typeof value === "function" ? value.bind(client) : value;
  },
}) as PrismaClient;
