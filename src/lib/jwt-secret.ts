// Секрет подписи JWT-сессий. Общий для middleware (Edge) и сервера (Node),
// поэтому здесь нет импортов Node.js.

/** Значения-заглушки из примеров — с ними подпись может подделать кто угодно. */
const PLACEHOLDERS = new Set([
  "change-me-to-a-long-random-secret-string",
  "insecure-dev-secret-change-me",
]);
const DEV_SECRET = "insecure-dev-secret-change-me";

let warned = false;

export function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET?.trim() ?? "";

  if (process.env.NODE_ENV === "production") {
    // На продакшене без настоящего секрета не работаем вообще.
    if (!secret || PLACEHOLDERS.has(secret)) {
      throw new Error(
        "JWT_SECRET не задан (или оставлен пример из .env.example). " +
          "Сгенерируйте: openssl rand -base64 48 — и пропишите в .env",
      );
    }
    if (secret.length < 32 && !warned) {
      warned = true;
      console.warn("⚠️  JWT_SECRET короче 32 символов — рекомендуется сменить на более длинный.");
    }
    return new TextEncoder().encode(secret);
  }

  if (!secret && !warned) {
    warned = true;
    console.warn("⚠️  JWT_SECRET не задан — используется значение для разработки.");
  }
  return new TextEncoder().encode(secret || DEV_SECRET);
}
