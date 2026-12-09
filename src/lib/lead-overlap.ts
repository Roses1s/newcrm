// Пересечения карточек (0.19.0): другие лиды с тем же ИНН, телефоном или
// e-mail. Дубль по ИНН создать нельзя (ИНН у компании один); совпадение
// телефона или e-mail — только предупреждение (один номер бывает у разных
// фирм). Видно то же, что и в «Клиентах»: название, менеджер, этап, дата
// последней заявки — у всех, ссылка — на свой лид (у Admin — на любой).
// Лид в отказе (0.19.1): «В отказе (причина) — Взять себе», ссылка — у всех.
import "server-only";
import { prisma } from "@/lib/db";
import { overlapKeys, phoneKey } from "@/lib/overlap-core";
import type { SessionPayload } from "@/lib/auth";
import type { LeadOverlap } from "@/lib/types";

const MAX_PER_FIELD = 5;

/**
 * Досчитать Lead.phoneKey у записей, где он ещё null (лиды до 0.19.6, из
 * seed). То же правило, что phoneKey(): только цифры, последние 10; меньше
 * 10 цифр — "". Запрос по индексу, без таких записей ничего не делает.
 */
async function fillPhoneKeys(): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "Lead" SET "phoneKey" = CASE
      WHEN length(regexp_replace(phone, '[^0-9]', '', 'g')) >= 10 THEN right(regexp_replace(phone, '[^0-9]', '', 'g'), 10)
      ELSE '' END
    WHERE "phoneKey" IS NULL`;
}

/** Пересечения для введённых ИНН, телефона и e-mail; `exceptId` — сам лид (страница лида). */
export async function findLeadOverlaps(
  viewer: SessionPayload,
  input: { inn?: string | null; phone?: string | null; email?: string | null },
  exceptId?: string | null,
): Promise<LeadOverlap[]> {
  const keys = overlapKeys(input);
  const not = exceptId ? { id: { not: exceptId } } : {};
  const [byInn, byEmail, phones] = await Promise.all([
    keys.inn ? prisma.lead.findMany({ where: { inn: keys.inn, ...not }, select: { id: true }, take: MAX_PER_FIELD }) : [],
    keys.email ? prisma.lead.findMany({ where: { email: keys.email, ...not }, select: { id: true }, take: MAX_PER_FIELD }) : [],
    // Телефон — по ключу Lead.phoneKey (индекс, 0.19.6); записи, где ключ
    // ещё не посчитан (null), тоже берём и сверяем в JS — результат верный
    // всегда, а ключи досчитываются ниже.
    keys.phone
      ? prisma.lead.findMany({
          where: { OR: [{ phoneKey: keys.phone }, { phoneKey: null }], ...not },
          select: { id: true, phone: true, phoneKey: true },
        })
      : [],
  ]);
  if (phones.some((l) => l.phoneKey === null)) {
    await fillPhoneKeys().catch((e) => console.error("Не удалось досчитать ключи телефонов:", e));
  }
  const byPhone = phones.filter((l) => phoneKey(l.phone) === keys.phone).slice(0, MAX_PER_FIELD);
  const hits: { field: LeadOverlap["field"]; id: string }[] = [
    ...byInn.map((l) => ({ field: "inn" as const, id: l.id })),
    ...byPhone.map((l) => ({ field: "phone" as const, id: l.id })),
    ...byEmail.map((l) => ({ field: "email" as const, id: l.id })),
  ];
  if (!hits.length) return [];
  const leads = await prisma.lead.findMany({
    where: { id: { in: [...new Set(hits.map((h) => h.id))] } },
    select: {
      id: true,
      company: true,
      assignedManagerId: true,
      assignedManager: { select: { name: true } },
      stage: { select: { name: true } },
      refusalReason: true,
      refusedAt: true,
      orders: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  const byId = new Map(leads.map((l) => [l.id, l]));
  const isAdmin = viewer.role === "ADMIN";
  return hits.flatMap((h) => {
    const l = byId.get(h.id);
    if (!l) return [];
    const own = l.assignedManagerId === viewer.userId;
    const refused = l.refusedAt !== null;
    return [
      {
        field: h.field,
        leadId: l.id,
        company: l.company,
        managerName: l.assignedManager?.name ?? null,
        stageName: l.stage?.name ?? null,
        lastOrderAt: l.orders[0]?.createdAt.toISOString() ?? null,
        own,
        // Лид в отказе (0.19.1) открывает любой — чтобы взять себе.
        canOpen: own || isAdmin || refused,
        refusalReason: refused ? (l.refusalReason ?? "без причины") : null,
      },
    ];
  });
}

/** Текст запрета: ИНН уже есть у другого лида (null — свободен). */
export async function innTakenError(inn: string, exceptId?: string): Promise<string | null> {
  const same = await prisma.lead.findFirst({
    where: { inn, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { company: true, refusedAt: true, assignedManager: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (!same) return null;
  if (same.refusedAt) {
    return `ИНН ${inn} уже есть в CRM: «${same.company}» — в отказе. Второй лид с этим ИНН создать нельзя — откройте его в «Клиентах» и нажмите «Взять себе»`;
  }
  const who = same.assignedManager?.name ? ` — менеджер ${same.assignedManager.name}` : "";
  return `ИНН ${inn} уже есть в CRM: «${same.company}»${who}. Второй лид с этим ИНН создать нельзя`;
}
