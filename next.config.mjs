/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Prisma и её бинарники движка не должны бандлиться в серверные компоненты Next.
  experimental: {
    serverComponentsExternalPackages: ["@prisma/client", "prisma"],
  },
  // Для Этапа 1 ESLint не настроен — не блокируем сборку.
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
