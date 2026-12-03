import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import type { Role, SessionUser } from "@/lib/types";

const SESSION_COOKIE = "session";
const MAX_AGE = 60 * 60 * 24 * 7; // 7 дней

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    // На продакшене обязательно задайте JWT_SECRET в .env
    console.warn("⚠️  JWT_SECRET не задан — используется значение по умолчанию (небезопасно!).");
  }
  return new TextEncoder().encode(secret || "insecure-dev-secret-change-me");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/** Содержимое JWT в cookie. */
interface TokenPayload {
  userId: string;
  /** Версия сессии пользователя на момент входа. */
  sv: number;
}

/** Данные сессии — всегда актуальные (из БД). */
export interface SessionPayload {
  userId: string;
  role: Role;
  name: string;
  email: string;
}

async function signSession(payload: TokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecret());
}

async function verifyToken(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (!payload.userId) return null;
    return {
      userId: String(payload.userId),
      // Токены, выданные до появления версий сессий, считаем версией 0.
      sv: Number(payload.sv ?? 0),
    };
  } catch {
    return null;
  }
}

/**
 * Флаг Secure ставим, только если запрос пришёл по HTTPS (Nginx передаёт
 * X-Forwarded-Proto). Иначе при работе по HTTP (SKIP_SSL=1, проверка по IP)
 * браузер не сохранит cookie и вход будет невозможен.
 */
function isHttpsRequest(): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  const proto = headers().get("x-forwarded-proto");
  return proto ? proto.split(",")[0].trim() === "https" : true;
}

export async function createSessionCookie(payload: TokenPayload) {
  const token = await signSession(payload);
  cookies().set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(),
    path: "/",
    maxAge: MAX_AGE,
  });
}

export function clearSessionCookie() {
  cookies().delete(SESSION_COOKIE);
}

/**
 * Проверяет cookie и сверяет её с БД: пользователь существует, активен и
 * версия сессии совпадает (после смены пароля / отключения старые сессии
 * недействительны). Результат кешируется в пределах одного запроса.
 */
const loadSessionUser = cache(async (): Promise<SessionUser | null> => {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;

  const { prisma } = await import("@/lib/db");
  const user = await prisma.user.findUnique({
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
  });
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
