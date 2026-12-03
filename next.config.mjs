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

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Не сообщаем «X-Powered-By: Next.js».
  poweredByHeader: false,
  // next/image не используется — оптимизатор изображений не нужен.
  images: { unoptimized: true },
  // Prisma и её бинарники движка не должны бандлиться в серверные компоненты Next.
  experimental: {
    serverComponentsExternalPackages: ["@prisma/client", "prisma"],
  },
  // ESLint в проекте не настроен — не блокируем сборку.
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
