// Подготовка базы к новой схеме — шаги перехода версий до 0.19.8.
// С 0.19.8 схема ведётся миграциями Prisma (prisma/migrations), и этот скрипт
// запускается только один раз — из prisma/migrate-db.ts, для базы, созданной
// ещё через `db push` (до сверки со схемой и начальной миграции). Новые
// изменения схемы и данных сюда больше не пишутся — только миграциями.
//
// История (до 0.19.8 запускался при каждом старте ПЕРЕД `prisma db push`):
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
//
// Версия 0.15.0: точки маршрута заявки (таблица OrderStop). Город и адрес
// загрузки/выгрузки каждой заявки переносятся в первую точку (город — из
// поля города, улица — часть адреса после первой запятой), затем колонки
// loadingAddress, unloadingAddress, loadingCity, unloadingCity удаляются.
//
// Версия 0.17.2: справочник перевозчиков (таблица Carrier). Создаётся здесь
// (как её создал бы `db push`) и один раз заполняется из заявок — объединение
// по ИНН, без ИНН — по названию (mergeCarriersFromOrders). Потом таблица уже
// есть, и шаг не повторяется: удалённые из справочника записи не вернутся.
//
// Версия 0.18.0: справочник городов (таблица City, колонка OrderStop.cityId).
// Создаётся здесь (DDL — как у `db push`), один раз заполняется начальным
// списком (1117 городов HFLabs), точки маршрута с однозначным названием
// связываются с городом справочника (текст — как в справочнике). На новой
// установке таблицу создаёт `db push`, а заполняет seed.

import { PrismaClient } from "@prisma/client";
import { DEFAULT_STAGES, WAITING_STAGE_NAME, normStageName } from "./stages-core";
import { mergeCarriersFromOrders, type OrderCarrierFields } from "./carriers-core";
import { linkStopsToCities, seedCities } from "./cities-seed";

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

      // 1. Лиды без этапа (старые данные, до 0.10) — в этап своего менеджера.
      // С 0.19.1 этап снова может быть пустым — у лидов в отказе (колонка
      // refusedAt есть): тогда шаг не нужен и этап обязательным не делается.
      const stageInfo = await columnInfo(tx, "Lead", "stageId");
      if (stageInfo?.is_nullable === "YES" && !(await columnInfo(tx, "Lead", "refusedAt"))) {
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
      //    Только пока есть адрес (до шага 7 — переноса в точки маршрута).
      if ((await tableExists(tx, "Order")) && (await columnInfo(tx, "Order", "loadingAddress"))) {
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

      // 7. Точки маршрута 0.15.0: адрес и город заявки → первая точка загрузки
      //    и выгрузки. Таблицу создаём здесь (как её создал бы `db push`),
      //    чтобы перенести данные до удаления старых колонок.
      if ((await tableExists(tx, "Order")) && (await columnInfo(tx, "Order", "loadingAddress"))) {
        const kindType = await tx.$queryRawUnsafe<{ n: number }[]>(
          `SELECT COUNT(*)::int AS n FROM pg_type WHERE typname = 'OrderStopKind' AND typnamespace = current_schema()::regnamespace`,
        );
        if (kindType[0].n === 0) {
          await tx.$executeRawUnsafe(`CREATE TYPE "OrderStopKind" AS ENUM ('LOADING', 'UNLOADING')`);
        }
        if (!(await tableExists(tx, "OrderStop"))) {
          await tx.$executeRawUnsafe(`
            CREATE TABLE "OrderStop" (
              "id" TEXT NOT NULL,
              "orderId" TEXT NOT NULL,
              "kind" "OrderStopKind" NOT NULL,
              "position" INTEGER NOT NULL DEFAULT 0,
              "city" TEXT,
              "street" TEXT,
              "contact" TEXT,
              CONSTRAINT "OrderStop_pkey" PRIMARY KEY ("id")
            )`);
          await tx.$executeRawUnsafe(
            `CREATE INDEX "OrderStop_orderId_kind_position_idx" ON "OrderStop"("orderId", "kind", "position")`,
          );
          await tx.$executeRawUnsafe(
            `ALTER TABLE "OrderStop" ADD CONSTRAINT "OrderStop_orderId_fkey" FOREIGN KEY ("orderId")
               REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
          );
        }
        const hasCity = !!(await columnInfo(tx, "Order", "loadingCity"));
        let moved = 0;
        for (const [kind, address, city] of [
          ["LOADING", "loadingAddress", "loadingCity"],
          ["UNLOADING", "unloadingAddress", "unloadingCity"],
        ]) {
          // Город — из поля города (или из адреса до запятой); улица — адрес
          // после первой запятой (без запятой — весь адрес, если это не город).
          const addrCity = `NULLIF(LEFT(BTRIM(SPLIT_PART(o."${address}", ',', 1)), 100), '')`;
          const cityExpr = hasCity ? `COALESCE(NULLIF(BTRIM(o."${city}"), ''), ${addrCity})` : addrCity;
          moved += await tx.$executeRawUnsafe(`
            INSERT INTO "OrderStop" ("id", "orderId", "kind", "position", "city", "street")
            SELECT 'c' || md5(random()::text || clock_timestamp()::text || o.id || '${kind}'),
                   o.id, '${kind}'::"OrderStopKind", 0, ${cityExpr},
                   NULLIF(LEFT(BTRIM(CASE
                     WHEN POSITION(',' IN o."${address}") > 0 THEN SUBSTRING(o."${address}" FROM POSITION(',' IN o."${address}") + 1)
                     WHEN BTRIM(o."${address}") = ${cityExpr} THEN ''
                     ELSE o."${address}"
                   END), 300), '')
              FROM "Order" o
             WHERE NOT EXISTS (SELECT 1 FROM "OrderStop" s WHERE s."orderId" = o.id AND s.kind = '${kind}'::"OrderStopKind")`);
        }
        for (const col of ["loadingAddress", "unloadingAddress", "loadingCity", "unloadingCity"]) {
          await tx.$executeRawUnsafe(`ALTER TABLE "Order" DROP COLUMN IF EXISTS "${col}"`);
        }
        log.push(`точки маршрута заявок созданы из адресов — ${moved}; старые колонки адреса и города удалены`);
      }

      // 8. Справочник перевозчиков 0.17.2: таблица (DDL — как у `db push`)
      //    и первичное заполнение из заявок.
      if ((await tableExists(tx, "Order")) && !(await tableExists(tx, "Carrier"))) {
        await tx.$executeRawUnsafe(`
          CREATE TABLE "Carrier" (
            "id" TEXT NOT NULL,
            "name" TEXT NOT NULL,
            "nameKey" TEXT NOT NULL,
            "inn" TEXT,
            "contact" TEXT,
            "email" TEXT,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "Carrier_pkey" PRIMARY KEY ("id")
          )`);
        await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX "Carrier_inn_key" ON "Carrier"("inn")`);
        await tx.$executeRawUnsafe(`CREATE INDEX "Carrier_nameKey_idx" ON "Carrier"("nameKey")`);
        const orders = await tx.$queryRawUnsafe<OrderCarrierFields[]>(
          `SELECT "carrierName", "carrierInn", "carrierContact", "carrierEmail", "createdAt" FROM "Order"`,
        );
        const carriers = mergeCarriersFromOrders(orders);
        for (const c of carriers) {
          await tx.$executeRawUnsafe(
            `INSERT INTO "Carrier" ("id", "name", "nameKey", "inn", "contact", "email", "updatedAt")
             VALUES ('c' || md5(random()::text || clock_timestamp()::text || $1), $1, $2, $3, $4, $5, CURRENT_TIMESTAMP)`,
            c.name,
            c.nameKey,
            c.inn,
            c.contact,
            c.email,
          );
        }
        log.push(`справочник перевозчиков создан; добавлено из заявок — ${carriers.length}`);
      }

      // 9. Справочник городов 0.18.0: тип, таблица и колонка точки маршрута
      //    (DDL — как у `db push`), начальный список и связывание точек.
      if ((await tableExists(tx, "OrderStop")) && !(await tableExists(tx, "City"))) {
        await tx.$executeRawUnsafe(`CREATE TYPE "CitySource" AS ENUM ('SEED', 'DADATA', 'MANUAL')`);
        await tx.$executeRawUnsafe(`
          CREATE TABLE "City" (
            "id" TEXT NOT NULL,
            "name" TEXT NOT NULL,
            "nameKey" TEXT NOT NULL,
            "region" TEXT,
            "fiasId" TEXT,
            "lat" DOUBLE PRECISION,
            "lon" DOUBLE PRECISION,
            "population" INTEGER,
            "source" "CitySource" NOT NULL DEFAULT 'MANUAL',
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "City_pkey" PRIMARY KEY ("id")
          )`);
        await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX "City_fiasId_key" ON "City"("fiasId")`);
        await tx.$executeRawUnsafe(`CREATE INDEX "City_nameKey_idx" ON "City"("nameKey")`);
        await tx.$executeRawUnsafe(`ALTER TABLE "OrderStop" ADD COLUMN IF NOT EXISTS "cityId" TEXT`);
        await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "OrderStop_cityId_idx" ON "OrderStop"("cityId")`);
        await tx.$executeRawUnsafe(
          `ALTER TABLE "OrderStop" ADD CONSTRAINT "OrderStop_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
        );
        const added = await seedCities(tx);
        const linked = await linkStopsToCities(tx);
        log.push(`справочник городов создан — ${added}; точек маршрута связано с городами — ${linked}`);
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
