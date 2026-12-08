// Отказ / «Проигрыш» (0.19.1): причины отказа и права на лид в отказе.
// Лид в отказе — без менеджера и этапа (assignedManagerId = stageId = null,
// refusedAt задан): его нет на канбане и в «Звонках», в «Клиентах» он с
// лентой «ПРОИГРЫШ», карточку может открыть любой — только чтение, пока
// кто-нибудь не нажмёт «Взять себе».
import "server-only";
import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth";
import type { RefusalReasonDTO } from "@/lib/types";

/** Начальный список причин (заказчик, 0.19.1); дальше его ведёт Admin. */
export const DEFAULT_REFUSAL_REASONS: { name: string; requireComment?: boolean }[] = [
  { name: "Дорого" },
  { name: "Нет перевозок" },
  { name: "Работают с другим поставщиком" },
  { name: "Не выходит на связь" },
  { name: "Неверные контакты" },
  { name: "Не наш клиент" },
  { name: "Другое", requireComment: true },
];

export const REFUSAL_LIMITS = { reason: 80, comment: 1000 } as const;

/**
 * Причины отказа по порядку. Пустой список (первый запуск) заполняется
 * начальным; удалить последнюю причину нельзя, поэтому список больше не
 * пустеет и удалённые Admin причины не возвращаются.
 */
export async function getRefusalReasons(): Promise<RefusalReasonDTO[]> {
  const select = { id: true, name: true, requireComment: true } as const;
  const orderBy = [{ position: "asc" as const }, { createdAt: "asc" as const }];
  let rows = await prisma.refusalReason.findMany({ select, orderBy });
  if (rows.length === 0) {
    await prisma.refusalReason.createMany({
      data: DEFAULT_REFUSAL_REASONS.map((r, i) => ({ name: r.name, requireComment: !!r.requireComment, position: i })),
      skipDuplicates: true,
    });
    rows = await prisma.refusalReason.findMany({ select, orderBy });
  }
  return rows;
}

/**
 * Ошибка доступа на ИЗМЕНЕНИЕ лида (null — можно): лид в отказе — только
 * чтение для всех, и для Admin; иначе — Admin или ответственный.
 */
export function leadEditError(session: SessionPayload, assignedManagerId: string | null): string | null {
  if (assignedManagerId === null) return "Лид в отказе — сначала нажмите «Взять себе»";
  if (session.role === "ADMIN" || assignedManagerId === session.userId) return null;
  return "Нет доступа к этому лиду";
}

/** Можно ли СМОТРЕТЬ лид: Admin, ответственный или любой — если лид в отказе. */
export function canViewLead(session: SessionPayload, assignedManagerId: string | null): boolean {
  return assignedManagerId === null || session.role === "ADMIN" || assignedManagerId === session.userId;
}
