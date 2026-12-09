// ESLint (0.19.7): правила Next.js (core-web-vitals) и TypeScript.
// Запуск: npm run lint. Проверяется в GitHub Actions (.github/workflows/check.yml).
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", "public/**", "uploads/**", "backups/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // «_» в начале имени — намеренно не используется; `{ a: _a, ...rest }` — отбросить поле.
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  // Обёртки Prisma для стенда в песочнице — CommonJS.
  { files: ["scripts/sandbox/prisma-wasm/*.js"], rules: { "@typescript-eslint/no-require-imports": "off" } },
];

export default config;
