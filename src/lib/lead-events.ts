// Автоматическая история изменений лида (записи «старое → новое (Поле)» в чаттере).
// Используется только на сервере (server actions).

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getOrderStatusMeta, getStageMeta } from "@/lib/constants";
import { formatDay, formatMoney } from "@/lib/utils";
import type { FieldChange, LeadStage, OrderStatus } from "@/lib/types";

type Db = Prisma.TransactionClient | typeof prisma;

/** Значения полей лида, изменения которых попадают в историю. */
export interface LeadSnapshot {
  company: string;
  contactName: string | null;
  phone: string;
  dealAmount: number | null;
  stage: string;
  route: string | null;
  cargoType: string | null;
  budget: string | null;
  nextCallDate: Date | null;
  managerName: string;
}

export const LEAD_SNAPSHOT_SELECT = {
  company: true,
  contactName: true,
  phone: true,
  dealAmount: true,
  stage: true,
  route: true,
  cargoType: true,
  budget: true,
  nextCallDate: true,
  assignedManager: { select: { name: true } },
} as const;

/** Результат запроса с LEAD_SNAPSHOT_SELECT → LeadSnapshot. */
export function toSnapshot(l: {
  company: string;
  contactName: string | null;
  phone: string;
  dealAmount: number | null;
  stage: string;
  route: string | null;
  cargoType: string | null;
  budget: string | null;
  nextCallDate: Date | null;
  assignedManager: { name: string };
}): LeadSnapshot {
  return { ...l, managerName: l.assignedManager.name };
}

export function stageLabel(stage: string): string {
  return getStageMeta(stage as LeadStage).label;
}

function dayOf(d: Date | null): string | null {
  return d ? formatDay(d.toISOString().slice(0, 10)) : null;
}

function money(v: number | null): string | null {
  return v == null ? null : `${formatMoney(v)} ₽`;
}

/** Поля в порядке показа: [подпись, значение для показа]. */
const FIELDS: [string, (s: LeadSnapshot) => string | null][] = [
  ["Этап", (s) => stageLabel(s.stage)],
  ["Ответственный", (s) => s.managerName],
  ["Компания / ФИО", (s) => s.company],
  ["Контактное лицо", (s) => s.contactName],
  ["Телефон", (s) => s.phone],
  ["Дата следующего звонка", (s) => dayOf(s.nextCallDate)],
  ["Маршрут", (s) => s.route],
  ["Тип груза", (s) => s.cargoType],
  ["Бюджет", (s) => s.budget],
  ["Сумма сделки", (s) => money(s.dealAmount)],
];

/** Список изменённых полей между двумя состояниями лида. */
export function diffLeads(before: LeadSnapshot, after: LeadSnapshot): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const [field, get] of FIELDS) {
    const from = get(before) || null;
    const to = get(after) || null;
    if (from !== to) changes.push({ field, from, to });
  }
  return changes;
}

/** Записывает событие в историю лида (пустые события пропускаются). */
export async function logLeadEvent(
  db: Db,
  params: { leadId: string; authorId: string; text?: string | null; changes?: FieldChange[] },
): Promise<void> {
  const changes = params.changes ?? [];
  if (!params.text && changes.length === 0) return;
  await db.leadEvent.create({
    data: {
      leadId: params.leadId,
      authorId: params.authorId,
      text: params.text ?? null,
      changes: changes.length ? (changes as unknown as Prisma.InputJsonValue) : undefined,
    },
  });
}

/** Смена этапа у нескольких лидов (перетаскивание на доске). */
export async function logStageChanges(
  db: Db,
  authorId: string,
  items: { leadId: string; from: string; to: string }[],
): Promise<void> {
  if (items.length === 0) return;
  await db.leadEvent.createMany({
    data: items.map((i) => ({
      leadId: i.leadId,
      authorId,
      changes: [
        { field: "Этап", from: stageLabel(i.from), to: stageLabel(i.to) },
      ] as unknown as Prisma.InputJsonValue,
    })),
  });
}

/** Передача лидов другому менеджеру (при отключении/удалении сотрудника). */
export async function logManagerTransfer(
  db: Db,
  authorId: string,
  leadIds: string[],
  fromName: string,
  toName: string,
): Promise<void> {
  if (leadIds.length === 0) return;
  await db.leadEvent.createMany({
    data: leadIds.map((leadId) => ({
      leadId,
      authorId,
      changes: [
        { field: "Ответственный", from: fromName, to: toName },
      ] as unknown as Prisma.InputJsonValue,
    })),
  });
}

export function orderStatusLabel(status: string): string {
  return getOrderStatusMeta(status as OrderStatus).label;
}
