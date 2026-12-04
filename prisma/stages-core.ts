// Общая логика этапов воронки: используется приложением (src/) и сидом.
// Без алиасов «@/…».

import type { Prisma, PrismaClient } from "@prisma/client";

export type Db = PrismaClient | Prisma.TransactionClient;

/** Допустимые цвета этапов (ключи; классы — в src/lib/constants.ts). */
export const STAGE_COLOR_KEYS = [
  "slate",
  "amber",
  "blue",
  "violet",
  "rose",
  "emerald",
  "sky",
  "orange",
  "teal",
  "pink",
] as const;

/** Название пятого стандартного этапа (0.14.2: «Уехали» + «Ждем заявку»). */
export const WAITING_STAGE_NAME = "Уехали, ждем заявку";

/**
 * Стандартные этапы — создаются каждому пользователю при первом заходе
 * (когда у него ещё нет ни одного этапа).
 */
export const DEFAULT_STAGES: { name: string; color: string }[] = [
  { name: "Новый", color: "slate" },
  { name: "Перезвонить", color: "amber" },
  { name: "Вышел на ЛПР", color: "blue" },
  { name: "Потенциальный", color: "violet" },
  { name: WAITING_STAGE_NAME, color: "emerald" },
];

export interface StageRow {
  id: string;
  name: string;
  color: string;
  position: number;
  ownerId: string;
}

const STAGE_SELECT = { id: true, name: true, color: true, position: true, ownerId: true } as const;

/** Нормализация названия для сравнения («Ё» = «Е», регистр и пробелы не важны). */
export function normStageName(name: string): string {
  return name.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}

/**
 * Гарантирует, что у менеджера есть этапы (если нет — создаёт стандартные).
 * Возвращает этапы по порядку.
 */
export async function ensureManagerStages(db: Db, managerId: string): Promise<StageRow[]> {
  const stages = await db.stage.findMany({
    where: { ownerId: managerId },
    orderBy: { position: "asc" },
    select: STAGE_SELECT,
  });
  if (stages.length > 0) return stages;
  await db.stage.createMany({
    data: DEFAULT_STAGES.map((s, i) => ({ ownerId: managerId, name: s.name, color: s.color, position: i })),
    skipDuplicates: true,
  });
  return db.stage.findMany({
    where: { ownerId: managerId },
    orderBy: { position: "asc" },
    select: STAGE_SELECT,
  });
}

/** Подбор этапа у нового владельца: то же название → та же позиция → первый. */
export function pickTargetStage(
  targetStages: StageRow[],
  from: { name: string; index: number } | null,
): StageRow {
  if (from) {
    const byName = targetStages.find((s) => normStageName(s.name) === normStageName(from.name));
    if (byName) return byName;
    if (from.index >= 0 && from.index < targetStages.length) return targetStages[from.index];
  }
  return targetStages[0];
}

export interface TransferResult {
  leadId: string;
  fromStage: string | null;
  toStage: string;
}

/**
 * Передаёт лиды другому менеджеру с переводом этапа в его воронку
 * (лиды ставятся в конец соответствующих колонок).
 */
export async function transferLeads(
  db: Db,
  fromManagerId: string,
  toManagerId: string,
  leadIds?: string[],
): Promise<TransferResult[]> {
  const targetStages = await ensureManagerStages(db, toManagerId);
  const fromStages = await db.stage.findMany({
    where: { ownerId: fromManagerId },
    orderBy: { position: "asc" },
    select: STAGE_SELECT,
  });
  const leads = await db.lead.findMany({
    where: {
      assignedManagerId: fromManagerId,
      ...(leadIds ? { id: { in: leadIds } } : {}),
    },
    orderBy: { position: "asc" },
    select: { id: true, stageId: true },
  });
  if (leads.length === 0) return [];

  // Текущее количество карточек в колонках получателя — чтобы ставить в конец.
  const counts = new Map<string, number>();
  for (const s of targetStages) {
    counts.set(s.id, await db.lead.count({ where: { stageId: s.id } }));
  }

  const results: TransferResult[] = [];
  for (const lead of leads) {
    const idx = fromStages.findIndex((s) => s.id === lead.stageId);
    const from = idx >= 0 ? { name: fromStages[idx].name, index: idx } : null;
    const target = pickTargetStage(targetStages, from);
    const position = counts.get(target.id) ?? 0;
    counts.set(target.id, position + 1);
    await db.lead.update({
      where: { id: lead.id },
      data: { assignedManagerId: toManagerId, stageId: target.id, position },
    });
    results.push({ leadId: lead.id, fromStage: from?.name ?? null, toStage: target.name });
  }
  await transferLeadTags(db, toManagerId, leads.map((l) => l.id));
  return results;
}

// ---------------------------------------------------------------------------
// Теги: у каждого менеджера свой набор
// ---------------------------------------------------------------------------

/** Нормализация названия тега (как у этапов). */
export const normTagName = normStageName;

/**
 * Переносит теги лидов в набор нового владельца: тег с тем же названием
 * (без учёта регистра) или новый с тем же цветом. Старые теги остаются
 * у прежнего менеджера.
 */
export async function transferLeadTags(db: Db, toManagerId: string, leadIds: string[]): Promise<void> {
  if (leadIds.length === 0) return;
  const links = await db.leadTag.findMany({
    where: { leadId: { in: leadIds }, tag: { ownerId: { not: toManagerId } } },
    select: { leadId: true, createdAt: true, tag: { select: { name: true, color: true } } },
  });
  if (links.length === 0) return;

  const own = await db.tag.findMany({ where: { ownerId: toManagerId }, select: { id: true, name: true } });
  const byKey = new Map(own.map((t) => [normTagName(t.name), t.id]));
  const target: { leadId: string; tagId: string; createdAt: Date }[] = [];
  for (const link of links) {
    const key = normTagName(link.tag.name);
    let tagId = byKey.get(key);
    if (!tagId) {
      const created = await db.tag.create({
        data: { ownerId: toManagerId, name: link.tag.name, color: link.tag.color },
        select: { id: true },
      });
      tagId = created.id;
      byKey.set(key, tagId);
    }
    target.push({ leadId: link.leadId, tagId, createdAt: link.createdAt });
  }
  await db.leadTag.deleteMany({
    where: { leadId: { in: leadIds }, tag: { ownerId: { not: toManagerId } } },
  });
  await db.leadTag.createMany({ data: target, skipDuplicates: true });
}
