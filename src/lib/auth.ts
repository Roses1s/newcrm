import "server-only";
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

interface SessionPayload {
  userId: string;
  role: Role;
  name: string;
  email: string;
}

export async function signSession(
  payload: SessionPayload,
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecret());
}

async function verifySession(
  token: string,
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (!payload.userId) return null;
    return {
      userId: String(payload.userId),
      role: payload.role as Role,
      name: String(payload.name),
      email: String(payload.email),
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

export async function createSessionCookie(payload: SessionPayload) {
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

/** Возвращает данные сессии из cookie или null, если пользователь не авторизован. */
export async function getSession(): Promise<SessionPayload | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySession(token);
}

/**
 * Возвращает полного пользователя из БД по сессии.
 * Используйте в серверных компонентах, которым нужны актуальные данные.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await getSession();
  if (!session) return null;
  // Прямой импорт prisma здесь не нужен, чтобы не тянуть типы в этот файл.
  const { prisma } = await import("@/lib/db");
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      avatarUrl: true,
    },
  });
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as Role,
    avatarUrl: user.avatarUrl,
  };
}

export { SESSION_COOKIE, MAX_AGE };
