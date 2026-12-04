// Подготовка базы к новой схеме — запускается при каждом старте контейнера
// ПЕРЕД `prisma db push` (см. Dockerfile).
//
// `db push` без --accept-data-loss отказывается удалять колонки и менять их
// тип, поэтому такие изменения выполняются здесь, явно и в одной транзакции.
// Повторный запуск безопасен: каждый шаг проверяет, нужен ли он.
//
// Шаг C код-ревью (v0.10):
//   • удаление устаревших колонок лида: stage (старый фиксированный этап),
//     dealAmount, route, cargoType, budget; удаление типа LeadStage;
//   • этап лида становится обязательным (stageId NOT NULL);
//   • ставки заявки — точный денежный тип DECIMAL(12,2) вместо float.
//
// Версия 0.13: новые статусы заявки (Новая, Проверена и подписана заявка,
// Машина загрузилась, Машина выгрузилась). Все существующие заявки получают
// статус «Новая» (так решил заказчик), старый тип перечисления удаляется.
//
// Версия 0.14.1: город загрузки / выгрузки — отдельные поля; у существующих
// заявок заполняются из адреса (часть до первой запятой).
//
// Версия 0.14.2: этапы «Уехали» и «Ждем заявку» объединяются в один
// «Уехали, ждем заявку» (лиды переносятся, порядок этапов пересчитывается).

import { PrismaClient } from "@prisma/client";
import { DEFAULT_STAGES, WAITING_STAGE_NAME, normStageName } from "./stages-core";

const prisma = new PrismaClient();

const LEGACY_LEAD_COLUMNS = ["stage", "dealAmount", "route", "cargoType", "budget"];
const MONEY_COLUMNS = ["clientRate", "carrierRate"];
/** Статусы заявки в порядке схемы (enum OrderStatus). */
const ORDER_STATUSES = ["NEW", "VERIFIED", "LOADED", "UNLOADED"];

/** Старое значение этапа → название стандартного этапа (DEFAULT_STAGES). */
const LEGACY_STAGE_NAMES: Record<string, string> = {
  NEW: "Новый",
  CALLBACK: "Перезвонить",
  LPR: "Вышел на ЛПР",
  POTENTIAL: "Потенциальный",
  LEFT: WAITING_STAGE_NAME,
  WAITING: WAITING_STAGE_NAME,
};

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function tableExists(tx: Tx, table: string): Promise<boolean> {
  const rows = await tx.$queryRawUnsafe<{ n: number }[]>(
    `SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1`,
    table,
  );
  return rows[0].n > 0;
}

async function columnInfo(tx: Tx, table: string, column: string) {
  const rows = await tx.$queryRawUnsafe<{ data_type: string; is_nullable: string }[]>(
    `SELECT data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
    table,
    column,
  );
  return rows[0] ?? null;
}

async function main() {
  const log: string[] = [];

  await prisma.$transaction(
    async (tx) => {
      // Новая установка — таблиц ещё нет, схему создаст `db push`.
      if (!(await tableExists(tx, "Lead"))) return;

      if (!(await tableExists(tx, "Stage"))) {
        throw new Error(
          "В базе нет таблицы этапов (Stage): сначала обновитесь до версии 0.9, затем до текущей.",
        );
      }

      // 1. Лиды без этапа (старые данные) — в этап своего менеджера.
      const stageInfo = await columnInfo(tx, "Lead", "stageId");
      if (stageInfo?.is_nullable === "YES") {
        const orphans = await tx.$queryRawUnsafe<{ n: number }[]>(
          `SELECT COUNT(*)::int AS n FROM "Lead" WHERE "stageId" IS NULL`,
        );
        if (orphans[0].n > 0) {
          // Менеджерам без этапов — стандартный набор.
          const owners = await tx.$queryRawUnsafe<{ id: string }[]>(
            `SELECT DISTINCT l."assignedManagerId" AS id FROM "Lead" l
              WHERE l."stageId" IS NULL
                AND NOT EXISTS (SELECT 1 FROM "Stage" s WHERE s."ownerId" = l."assignedManagerId")`,
          );
          for (const o of owners) {
            await tx.stage.createMany({
              data: DEFAULT_STAGES.map((s, i) => ({ ownerId: o.id, name: s.name, color: s.color, position: i })),
              skipDuplicates: true,
            });
          }
          // По старому этапу — в одноимённый этап менеджера…
          if (await columnInfo(tx, "Lead", "stage")) {
            for (const [legacy, name] of Object.entries(LEGACY_STAGE_NAMES)) {
              await tx.$executeRawUnsafe(
                `UPDATE "Lead" l SET "stageId" = s.id FROM "Stage" s
                  WHERE l."stageId" IS NULL AND l."stage"::text = $1
                    AND s."ownerId" = l."assignedManagerId" AND s."name" = $2`,
                legacy,
                name,
              );
            }
          }
          // …остальные — в первый этап менеджера.
          await tx.$executeRawUnsafe(
            `UPDATE "Lead" l SET "stageId" = (
                SELECT s.id FROM "Stage" s WHERE s."ownerId" = l."assignedManagerId"
                ORDER BY s."position" LIMIT 1)
              WHERE l."stageId" IS NULL`,
          );
          log.push(`лидов без этапа разложено по этапам — ${orphans[0].n}`);
        }
        await tx.$executeRawUnsafe(`ALTER TABLE "Lead" ALTER COLUMN "stageId" SET NOT NULL`);
        log.push("этап лида стал обязательным");
      }

      // 2. Устаревшие колонки лида.
      const dropped: string[] = [];
      for (const col of LEGACY_LEAD_COLUMNS) {
        if (await columnInfo(tx, "Lead", col)) {
          await tx.$executeRawUnsafe(`ALTER TABLE "Lead" DROP COLUMN "${col}"`);
          dropped.push(col);
        }
      }
      if (dropped.length) log.push(`удалены устаревшие колонки лида: ${dropped.join(", ")}`);
      const enumRows = await tx.$queryRawUnsafe<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM pg_type WHERE typname = 'LeadStage' AND typnamespace = current_schema()::regnamespace`,
      );
      if (enumRows[0].n > 0) {
        await tx.$executeRawUnsafe(`DROP TYPE "LeadStage"`);
        log.push("удалён тип LeadStage");
      }

      // 3. Ставки — точный денежный тип (значения округляются до копеек).
      for (const col of MONEY_COLUMNS) {
        const info = await columnInfo(tx, "Order", col);
        if (info && info.data_type === "double precision") {
          await tx.$executeRawUnsafe(
            `ALTER TABLE "Order" ALTER COLUMN "${col}" TYPE DECIMAL(12,2) USING ROUND("${col}"::numeric, 2)`,
          );
          log.push(`Order.${col} → DECIMAL(12,2)`);
        }
      }

      // 4. Статусы заявки 0.13: старые значения → «Новая».
      const labels = (
        await tx.$queryRawUnsafe<{ label: string }[]>(
          `SELECT e.enumlabel::text AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
            WHERE t.typname = 'OrderStatus' AND t.typnamespace = current_schema()::regnamespace
            ORDER BY e.enumsortorder`,
        )
      ).map((r) => r.label);
      if (labels.length > 0 && labels.join(",") !== ORDER_STATUSES.join(",") && (await tableExists(tx, "Order"))) {
        const n = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Order"`);
        await tx.$executeRawUnsafe(`ALTER TABLE "Order" ALTER COLUMN "status" DROP DEFAULT`);
        await tx.$executeRawUnsafe(`ALTER TYPE "OrderStatus" RENAME TO "OrderStatus_old"`);
        await tx.$executeRawUnsafe(
          `CREATE TYPE "OrderStatus" AS ENUM (${ORDER_STATUSES.map((v) => `'${v}'`).join(", ")})`,
        );
        await tx.$executeRawUnsafe(
          `ALTER TABLE "Order" ALTER COLUMN "status" TYPE "OrderStatus" USING 'NEW'::"OrderStatus"`,
        );
        await tx.$executeRawUnsafe(`ALTER TABLE "Order" ALTER COLUMN "status" SET DEFAULT 'NEW'`);
        await tx.$executeRawUnsafe(`DROP TYPE "OrderStatus_old"`);
        log.push(`новые статусы заявок; заявок переведено в «Новая» — ${n[0].n}`);
      }

      // 5. Города заявки (0.14.1): из адреса «Москва, ул. …» → «Москва».
      if (await tableExists(tx, "Order")) {
        for (const [city, address] of [
          ["loadingCity", "loadingAddress"],
          ["unloadingCity", "unloadingAddress"],
        ]) {
          if (await columnInfo(tx, "Order", city)) continue;
          await tx.$executeRawUnsafe(`ALTER TABLE "Order" ADD COLUMN "${city}" TEXT`);
          const n = await tx.$executeRawUnsafe(
            `UPDATE "Order" SET "${city}" = NULLIF(LEFT(BTRIM(SPLIT_PART("${address}", ',', 1)), 100), '')`,
          );
          log.push(`Order.${city} заполнен из адреса — ${n}`);
        }
      }

      // 6. Этапы 0.14.2: «Уехали» + «Ждем заявку» → «Уехали, ждем заявку»
      //    (у каждого, у кого есть оба этапа; лиды «Ждем заявку» — в конец).
      // Названия сравниваем в JS (как normStageName): lower() в базе с локалью C
      // не понижает регистр кириллицы.
      const stages = await tx.$queryRawUnsafe<{ id: string; owner: string; name: string }[]>(
        `SELECT id::text AS id, "ownerId"::text AS owner, name::text AS name FROM "Stage"`,
      );
      const byOwner = new Map<string, Map<string, string>>();
      for (const st of stages) {
        if (!byOwner.has(st.owner)) byOwner.set(st.owner, new Map());
        byOwner.get(st.owner)!.set(normStageName(st.name), st.id);
      }
      const pairs: { owner: string; leftId: string; waitId: string }[] = [];
      for (const [owner, names] of byOwner) {
        const leftId = names.get("уехали");
        const waitId = names.get("ждем заявку");
        if (leftId && waitId && !names.has(normStageName(WAITING_STAGE_NAME))) pairs.push({ owner, leftId, waitId });
      }
      let movedLeads = 0;
      for (const p of pairs) {
        movedLeads += await tx.$executeRawUnsafe(
          `UPDATE "Lead" SET "stageId" = $1,
                  position = position + (SELECT COALESCE(MAX(position) + 1, 0) FROM "Lead" WHERE "stageId" = $1)
            WHERE "stageId" = $2`,
          p.leftId,
          p.waitId,
        );
        await tx.$executeRawUnsafe(`DELETE FROM "Stage" WHERE id = $1`, p.waitId);
        await tx.$executeRawUnsafe(`UPDATE "Stage" SET name = $2, color = 'emerald' WHERE id = $1`, p.leftId, WAITING_STAGE_NAME);
        await tx.$executeRawUnsafe(
          `UPDATE "Stage" s SET position = r.rn - 1
             FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY position, id) AS rn FROM "Stage" WHERE "ownerId" = $1) r
            WHERE s.id = r.id`,
          p.owner,
        );
      }
      if (pairs.length) {
        log.push(`этапы «Уехали» и «Ждем заявку» объединены у ${pairs.length} польз.; перенесено лидов — ${movedLeads}`);
      }
    },
    { timeout: 120_000 },
  );

  console.log(
    log.length ? `Подготовка БД: ${log.join("; ")}` : "Подготовка БД: изменений не требуется",
  );
}

// Явный выход: за этим скриптом в команде запуска идут `db push` и старт
// приложения — повисшее соединение не должно их задерживать.
main()
  .then(
    () => 0,
    (e) => {
      console.error("Ошибка подготовки БД (данные не изменены):", e);
      return 1;
    },
  )
  .then(async (code) => {
    await Promise.race([prisma.$disconnect(), new Promise((r) => setTimeout(r, 5000))]);
    process.exit(code);
  });
