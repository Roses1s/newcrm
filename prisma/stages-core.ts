// Общая логика этапов воронки: используется приложением (src/), скриптом
// переноса данных (prisma/migrate-stages.ts) и сидом. Без алиасов «@/…».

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

/** Стандартные этапы — создаются каждому менеджеру. */
export const DEFAULT_STAGES: { name: string; color: string }[] = [
  { name: "Новый", color: "slate" },
  { name: "Перезвонить", color: "amber" },
  { name: "Вышел на ЛПР", color: "blue" },
  { name: "Потенциальный", color: "violet" },
  { name: "Уехали", color: "rose" },
  { name: "Ждем заявку", color: "emerald" },
];

/** Старые значения enum LeadStage → индекс в DEFAULT_STAGES. */
const LEGACY_ORDER = ["NEW", "CALLBACK", "LPR", "POTENTIAL", "LEFT", "WAITING"];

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
 * Гарантирует, что у менеджера есть этапы (если нет — создаёт стандартные),
 * и переносит его лиды без этапа (старые данные) в соответствующие этапы.
 * Возвращает этапы по порядку.
 */
export async function ensureManagerStages(db: Db, managerId: string): Promise<StageRow[]> {
  let stages = await db.stage.findMany({
    where: { ownerId: managerId },
    orderBy: { position: "asc" },
    select: STAGE_SELECT,
  });
  if (stages.length === 0) {
    await db.stage.createMany({
      data: DEFAULT_STAGES.map((s, i) => ({ ownerId: managerId, name: s.name, color: s.color, position: i })),
      skipDuplicates: true,
    });
    stages = await db.stage.findMany({
      where: { ownerId: managerId },
      orderBy: { position: "asc" },
      select: STAGE_SELECT,
    });
  }

  const orphans = await db.lead.findMany({
    where: { assignedManagerId: managerId, stageId: null },
    select: { id: true, legacyStage: true },
  });
  if (orphans.length > 0) {
    const byTarget = new Map<string, string[]>();
    for (const lead of orphans) {
      const idx = lead.legacyStage ? LEGACY_ORDER.indexOf(lead.legacyStage) : 0;
      const defaultName = DEFAULT_STAGES[idx]?.name;
      const target =
        stages.find((s) => defaultName && normStageName(s.name) === normStageName(defaultName)) ??
        stages[Math.min(Math.max(idx, 0), stages.length - 1)] ??
        stages[0];
      const list = byTarget.get(target.id) ?? [];
      list.push(lead.id);
      byTarget.set(target.id, list);
    }
    for (const [stageId, ids] of byTarget) {
      await db.lead.updateMany({ where: { id: { in: ids } }, data: { stageId } });
    }
  }
  return stages;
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
  return results;
}
