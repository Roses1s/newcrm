// Этапы воронки на сервере: обёртки над prisma/stages-core.ts.

import { prisma } from "@/lib/db";
import {
  ensureManagerStages,
  normStageName,
  pickTargetStage,
  transferLeads,
  type Db,
  type StageRow,
} from "../../prisma/stages-core";
import type { BoardColumn, StageDTO } from "@/lib/types";

export { ensureManagerStages, normStageName, pickTargetStage, transferLeads };
export type { Db, StageRow };

/** Этапы нескольких менеджеров (создаёт стандартные, если их ещё нет). */
export async function getStagesByManager(
  managerIds: string[],
): Promise<Record<string, StageDTO[]>> {
  const out: Record<string, StageDTO[]> = {};
  for (const id of managerIds) {
    out[id] = await ensureManagerStages(prisma, id);
  }
  return out;
}

/**
 * Колонки общей доски администратора: этапы всех менеджеров, объединённые
 * по названию. Порядок — как у менеджеров (новое название встаёт после
 * предыдущего этапа того же менеджера).
 */
export function mergeStageColumns(lists: StageDTO[][]): BoardColumn[] {
  const out: BoardColumn[] = [];
  const keyOf = (name: string) => `n:${normStageName(name)}`;
  for (const list of lists) {
    let prevIndex = -1;
    for (const s of list) {
      const key = keyOf(s.name);
      const found = out.findIndex((c) => c.key === key);
      if (found >= 0) {
        prevIndex = found;
        continue;
      }
      const col: BoardColumn = { key, stageId: null, name: s.name, color: s.color };
      if (prevIndex < 0) {
        out.splice(0, 0, col);
        prevIndex = 0;
      } else {
        out.splice(prevIndex + 1, 0, col);
        prevIndex += 1;
      }
    }
  }
  return out;
}

export function stagesToColumns(list: StageDTO[]): BoardColumn[] {
  return list.map((s) => ({ key: s.id, stageId: s.id, name: s.name, color: s.color }));
}
