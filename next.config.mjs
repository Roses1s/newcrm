/** Заголовки безопасности для всех страниц и API. */
const securityHeaders = [
  // Сайт нельзя встроить в чужую страницу (защита от clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  // Браузер не «угадывает» тип файла — только тот, что прислал сервер.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Адреса страниц CRM не уходят на сторонние сайты в заголовке Referer.
  { key: "Referrer-Policy", value: "same-origin" },
  // CRM не нужны камера, микрофон, геолокация и платежи.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

/**
 * Content-Security-Policy (0.19.5) — пока в режиме «только сообщать»
 * (Report-Only): браузер ничего не блокирует, а нарушения присылает на
 * /api/csp-report (строки «CSP:» в логах приложения). Когда нарушений нет —
 * переименовать заголовок в «Content-Security-Policy».
 * 'unsafe-inline' у скриптов нужен Next.js (встроенные скрипты гидратации
 * без nonce), у стилей — Radix/inline style. 'unsafe-eval' — только в
 * разработке (горячая перезагрузка).
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  // Просмотрщик PDF — фрейм со своим файлом (/api/attachments/…).
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "report-uri /api/csp-report",
].join("; ");
securityHeaders.push({ key: "Content-Security-Policy-Report-Only", value: csp });

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Не сообщаем «X-Powered-By: Next.js».
  poweredByHeader: false,
  // next/image не используется — оптимизатор изображений не нужен.
  images: { unoptimized: true },
  // Prisma и её бинарники движка не должны бандлиться в серверные компоненты Next.
  serverExternalPackages: ["@prisma/client", "prisma"],
  // ESLint (0.19.7) запускается отдельно — `npm run lint` и GitHub Actions
  // (.github/workflows/check.yml); сборку на сервере он не останавливает.
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Файлы чаттера (PDF) открываются в просмотрщике CRM во фрейме (0.15.3) —
      // только на своих страницах; чужие сайты встроить их по-прежнему не могут.
      // Более позднее правило с тем же заголовком заменяет «DENY».
      { source: "/api/attachments/:id", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
};

export default nextConfig;
