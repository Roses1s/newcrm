import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { getJwtSecret } from "@/lib/jwt-secret";
import type { Role, SessionUser } from "@/lib/types";

const SESSION_COOKIE = "session";
const MAX_AGE = 60 * 60 * 24 * 7; // 7 дней

/**
 * Стоимость bcrypt (0.19.5: 10 → 12, ~4× дороже подбор по украденной базе).
 * Старые хэши (10) работают и пересчитываются при входе — см. needsRehash.
 */
export const BCRYPT_COST = 12;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

/** Хэш сделан с меньшей стоимостью, чем сейчас нужна, — пересчитать при входе. */
export function needsRehash(hash: string): boolean {
  try {
    return bcrypt.getRounds(hash) < BCRYPT_COST;
  } catch {
    return false;
  }
}

export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Хэш-пустышка: проверка для несуществующего email занимает столько же
 * времени. Стоимость — как у BCRYPT_COST (12).
 */
const DUMMY_HASH = "$2a$12$dOJHljs346lzxcpKkTH5SeegQoIoYasTUFfvNF7zs7s1n6u.uTCIC";

/** Сравнение с хэшем-пустышкой (вход с несуществующим email). Всегда false. */
export async function verifyDummyPassword(password: string): Promise<false> {
  await bcrypt.compare(password, DUMMY_HASH);
  return false;
}

/** Содержимое JWT в cookie. */
interface TokenPayload {
  userId: string;
  /** Версия сессии пользователя на момент входа. */
  sv: number;
  /** Идентификатор сессии — по нему сессия отзывается при выходе. */
  jti?: string;
  /** Срок действия (секунды Unix). */
  exp?: number;
}

/** Данные сессии — всегда актуальные (из БД). */
export interface SessionPayload {
  userId: string;
  role: Role;
  name: string;
  email: string;
}

async function signSession(payload: { userId: string; sv: number }): Promise<string> {
  return new SignJWT({ userId: payload.userId, sv: payload.sv })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getJwtSecret());
}

async function verifyToken(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.userId) return null;
    return {
      userId: String(payload.userId),
      // Токены, выданные до появления версий сессий, считаем версией 0.
      sv: Number(payload.sv ?? 0),
      jti: typeof payload.jti === "string" ? payload.jti : undefined,
      exp: typeof payload.exp === "number" ? payload.exp : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Нужен ли cookie сессии флаг Secure (передавать только по HTTPS).
 *
 *  • Разработка (`next dev`) — нет: localhost работает по HTTP.
 *  • Продакшн за Nginx — по заголовку X-Forwarded-Proto, который Nginx
 *    выставляет всегда (`proxy_set_header X-Forwarded-Proto $scheme`):
 *    «https» → да, «http» → нет (сайт открыт по IP без сертификата,
 *    SKIP_SSL=1 — иначе браузер не сохранит cookie и войти будет нельзя).
 *  • Продакшн без заголовка (запрос пришёл в обход Nginx, например на
 *    127.0.0.1:3000) — да: по умолчанию выбираем более безопасный вариант.
 */
async function isHttpsRequest(): Promise<boolean> {
  if (process.env.NODE_ENV !== "production") return false;
  const proto = (await headers()).get("x-forwarded-proto");
  if (!proto) return true;
  // За несколькими прокси заголовок может быть списком — важен первый.
  return proto.split(",")[0].trim().toLowerCase() === "https";
}

export async function createSessionCookie(payload: { userId: string; sv: number }) {
  const token = await signSession(payload);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: await isHttpsRequest(),
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * Выход: текущая сессия заносится в список отозванных — даже если cookie
 * успели скопировать, она больше не действует. Другие устройства
 * пользователя остаются в системе.
 */
export async function revokeCurrentSession(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const payload = token ? await verifyToken(token) : null;
  if (!payload?.jti) return;
  const { prisma } = await import("@/lib/db");
  const expiresAt = new Date((payload.exp ?? Math.floor(Date.now() / 1000) + MAX_AGE) * 1000);
  await prisma.revokedSession.upsert({
    where: { jti: payload.jti },
    create: { jti: payload.jti, expiresAt },
    update: {},
  });
  // Заодно чистим записи об истёкших сессиях — они уже не нужны.
  await prisma.revokedSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}

/**
 * Проверяет cookie и сверяет её с БД: пользователь существует, активен и
 * версия сессии совпадает (после смены пароля / отключения старые сессии
 * недействительны). Результат кешируется в пределах одного запроса.
 */
const loadSessionUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;

  const { prisma } = await import("@/lib/db");
  const [user, revoked] = await Promise.all([
    prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        avatarUrl: true,
        isActive: true,
        sessionVersion: true,
      },
    }),
    payload.jti
      ? prisma.revokedSession.findUnique({ where: { jti: payload.jti }, select: { jti: true } })
      : null,
  ]);
  if (revoked) return null;
  if (!user || !user.isActive || user.sessionVersion !== payload.sv) return null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as Role,
    avatarUrl: user.avatarUrl,
  };
});

/** Возвращает данные сессии или null, если пользователь не авторизован. */
export async function getSession(): Promise<SessionPayload | null> {
  const user = await loadSessionUser();
  if (!user) return null;
  return { userId: user.id, role: user.role, name: user.name, email: user.email };
}

/** Возвращает текущего пользователя (актуальные данные из БД) или null. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  return loadSessionUser();
}

export { SESSION_COOKIE, MAX_AGE };
