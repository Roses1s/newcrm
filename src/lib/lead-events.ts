// Автоматическая история изменений лида (записи «старое → новое (Поле)» в чаттере).
// Используется только на сервере (server actions).

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { edoLabel, getOrderStatusMeta, priorityStars } from "@/lib/constants";
import { formatDay } from "@/lib/utils";
import type { FieldChange, OrderStatus } from "@/lib/types";

type Db = Prisma.TransactionClient | typeof prisma;

/** Значения полей лида, изменения которых попадают в историю. */
export interface LeadSnapshot {
  company: string;
  contactName: string | null;
  phone: string;
  stageName: string;
  priority: number;
  nextCallDate: Date | null;
  managerName: string;
  inn: string | null;
  email: string | null;
  edoOperator: string | null;
  accountant: string | null;
}

export const LEAD_SNAPSHOT_SELECT = {
  company: true,
  contactName: true,
  phone: true,
  priority: true,
  nextCallDate: true,
  inn: true,
  email: true,
  edoOperator: true,
  accountant: true,
  stage: { select: { name: true } },
  assignedManager: { select: { name: true } },
} as const;

/** Результат запроса с LEAD_SNAPSHOT_SELECT → LeadSnapshot. */
export function toSnapshot(l: {
  company: string;
  contactName: string | null;
  phone: string;
  priority: number;
  nextCallDate: Date | null;
  inn: string | null;
  email: string | null;
  edoOperator: string | null;
  accountant: string | null;
  stage: { name: string } | null;
  assignedManager: { name: string } | null;
}): LeadSnapshot {
  return {
    company: l.company,
    contactName: l.contactName,
    phone: l.phone,
    priority: l.priority,
    nextCallDate: l.nextCallDate,
    stageName: l.stage?.name ?? "—",
    managerName: l.assignedManager?.name ?? "—",
    inn: l.inn,
    email: l.email,
    edoOperator: l.edoOperator,
    accountant: l.accountant,
  };
}

function dayOf(d: Date | null): string | null {
  return d ? formatDay(d.toISOString().slice(0, 10)) : null;
}


/** Поля в порядке показа: [подпись, значение для показа]. */
const FIELDS: [string, (s: LeadSnapshot) => string | null][] = [
  ["Этап", (s) => s.stageName],
  ["Приоритет", (s) => priorityStars(s.priority)],
  ["Ответственный", (s) => s.managerName],
  ["Компания", (s) => s.company],
  ["Контактное лицо", (s) => s.contactName],
  ["Телефон", (s) => s.phone],
  ["Дата следующего звонка", (s) => dayOf(s.nextCallDate)],
  ["ИНН", (s) => s.inn],
  ["E-mail", (s) => s.email],
  ["Оператор ЭДО", (s) => edoLabel(s.edoOperator) ?? s.edoOperator],
  ["Бухгалтер", (s) => s.accountant],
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
  params: {
    leadId: string;
    authorId: string;
    text?: string | null;
    changes?: FieldChange[];
    /** Событие чаттера заявки (0.13). */
    orderId?: string | null;
  },
): Promise<void> {
  const changes = params.changes ?? [];
  if (!params.text && changes.length === 0) return;
  await db.leadEvent.create({
    data: {
      leadId: params.leadId,
      orderId: params.orderId ?? null,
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
      changes: [{ field: "Этап", from: i.from, to: i.to }] as unknown as Prisma.InputJsonValue,
    })),
  });
}

/** Передача лидов другому менеджеру (при отключении/удалении сотрудника). */
export async function logManagerTransfer(
  db: Db,
  authorId: string,
  moved: { leadId: string; fromStage: string | null; toStage: string }[],
  fromName: string,
  toName: string,
): Promise<void> {
  if (moved.length === 0) return;
  await db.leadEvent.createMany({
    data: moved.map((m) => {
      const changes: FieldChange[] = [{ field: "Ответственный", from: fromName, to: toName }];
      if (m.fromStage !== m.toStage) changes.push({ field: "Этап", from: m.fromStage, to: m.toStage });
      return { leadId: m.leadId, authorId, changes: changes as unknown as Prisma.InputJsonValue };
    }),
  });
}

export function orderStatusLabel(status: string): string {
  return getOrderStatusMeta(status as OrderStatus).label;
}
