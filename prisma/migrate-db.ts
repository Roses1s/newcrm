// Схема базы при старте контейнера (0.19.8) — Prisma Migrate вместо `db push`.
// Запускается из Dockerfile перед `npm run start`; повторный запуск безопасен.
//
// Каждое изменение схемы — отдельная папка prisma/migrations/<имя>/migration.sql,
// применённые записаны в таблице _prisma_migrations. `prisma migrate deploy`
// применяет только новые папки, по порядку, и останавливается на первой ошибке.
//
// Три случая:
//   1. История миграций уже ведётся (_prisma_migrations есть) → migrate deploy.
//   2. Пустая база (новая установка) → migrate deploy создаёт всю схему (0_init).
//   3. База создана до 0.19.8 через `db push` (таблицы есть, истории нет) —
//      один раз, автоматически:
//      а) prisma/prepare-db.ts — старые шаги перехода (на актуальной базе
//         ничего не меняет, как и при каждом запуске до 0.19.8);
//      б) сверка базы со снимком схемы 0_init — prisma/baseline.prisma
//         (`migrate diff --exit-code`, только чтение);
//      в) совпадает → 0_init отмечается применённой (`migrate resolve
//         --applied`, данные и таблицы не трогаются), затем migrate deploy
//         (применит миграции, появившиеся после 0_init, если они есть);
//         не совпадает → запуск останавливается, база не меняется, в логе —
//         список расхождений.

import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { PrismaClient } from "@prisma/client";

/** Начальная миграция: схема на момент перехода (0.19.8) и её снимок. */
const BASELINE = "0_init";
const BASELINE_SCHEMA = "prisma/baseline.prisma";

function run(cmd: string, args: string[], capture = false): SpawnSyncReturns<string> {
  return spawnSync(cmd, args, {
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    env: process.env,
  });
}

function must(r: SpawnSyncReturns<string>, what: string): void {
  if (r.status !== 0) throw new Error(`${what}: код ${r.status ?? r.signal ?? r.error?.message}`);
}

async function tablesState(): Promise<{ history: boolean; app: boolean }> {
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_name IN ('_prisma_migrations', 'Lead')`,
    );
    const names = new Set(rows.map((r) => r.table_name));
    return { history: names.has("_prisma_migrations"), app: names.has("Lead") };
  } finally {
    await Promise.race([prisma.$disconnect(), new Promise((r) => setTimeout(r, 5000))]);
  }
}

function baseline(): void {
  console.log("База создана до 0.19.8 (через db push) — переход на миграции Prisma.");
  must(run("npx", ["tsx", "prisma/prepare-db.ts"]), "Подготовка БД (prepare-db)");

  const url = process.env.DATABASE_URL ?? "";
  const diff = run(
    "npx",
    ["prisma", "migrate", "diff", "--from-url", url, "--to-schema-datamodel", BASELINE_SCHEMA, "--script", "--exit-code"],
    true,
  );
  if (diff.status === 2) {
    console.error(
      [
        "",
        "!! База не совпадает со схемой 0_init (0.19.8) — переход на миграции остановлен,",
        "!! сайт не запущен. Переход ничего в базе не менял. Расхождения (SQL, который",
        "!! привёл бы базу к схеме 0_init; НЕ выполнялся):",
        "",
        diff.stdout.trim(),
        "",
        "!! Если сервер обновляется с версии старше 0.19.7 — сначала выкатите 0.19.7",
        "!! (она приводит базу к схеме через db push), затем эту версию.",
        "",
      ].join("\n"),
    );
    throw new Error("расхождение базы и схемы");
  }
  if (diff.status !== 0) {
    console.error(diff.stderr || diff.stdout);
    throw new Error(`Сверка базы со схемой: код ${diff.status ?? diff.signal}`);
  }
  console.log("Сверка: база совпадает со схемой 0_init — она отмечается применённой.");
  must(run("npx", ["prisma", "migrate", "resolve", "--applied", BASELINE]), "migrate resolve");
}

async function main(): Promise<void> {
  const state = await tablesState();
  if (!state.history && state.app) baseline();
  else if (!state.history) console.log("Пустая база — схема создаётся миграциями.");
  must(run("npx", ["prisma", "migrate", "deploy"]), "migrate deploy");
}

main().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error("Ошибка при обновлении схемы БД:", e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
