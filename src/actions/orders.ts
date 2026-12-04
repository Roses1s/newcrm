"use server";

import { revalidatePath } from "next/cache";
import { logLeadEvent, orderStatusLabel } from "@/lib/lead-events";
import { prisma } from "@/lib/db";
import { isForeignKeyViolation, isNotFound, isUniqueViolation } from "@/lib/prisma-errors";
import { getSession } from "@/lib/auth";
import { isOrderStatus, VAT_VALUES } from "@/lib/constants";
import { removeAttachmentFiles } from "@/lib/uploads";
import { ORDER_INCLUDE, toOrderDTO, type OrderWithRelations } from "@/lib/mappers";
import type { OrderDTO, OrderInput, OrderPatch, OrderStatus, VatRate } from "@/lib/types";

type OrderResult = { ok: true; order: OrderDTO } | { ok: false; error: string };
type SimpleResult = { ok: true } | { ok: false; error: string };

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const MAX_TEXT = 300;
const MAX_COMMENT = 2000;
// Ставки — DECIMAL(12,2) в БД (до 9 999 999 999,99), храним с копейками.
const MAX_MONEY = 1_000_000_000;
const ORDER_GONE = "Заявка не найдена — возможно, её уже удалили";

// ---------------------------------------------------------------------------
// Проверка и нормализация полей формы
// ---------------------------------------------------------------------------

type OrderData = {
  status: OrderStatus;
  loadingAddress: string;
  unloadingAddress: string;
  loadingDate: Date | null;
  unloadingDate: Date | null;
  cargo: string | null;
  weightTons: number | null;
  volumeM3: number | null;
  vehicleType: string | null;
  clientRate: number | null;
  carrierRate: number | null;
  clientVat?: VatRate;
  carrierVat?: VatRate;
  carrierName: string | null;
  carrierInn?: string | null;
  carrierContact?: string | null;
  hasTrailer?: boolean;
  trailerPlate?: string | null;
  loadingCity?: string | null;
  unloadingCity?: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehiclePlate: string | null;
  comment: string | null;
};

class InputError extends Error {}

function text(value: unknown, label: string, max = MAX_TEXT): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new InputError(`Некорректное поле «${label}»`);
  const clean = value.trim();
  if (clean.length > max) throw new InputError(`Поле «${label}» длиннее ${max} символов`);
  return clean || null;
}

function num(value: unknown, label: string, max: number, decimals = 3): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new InputError(`«${label}» — укажите неотрицательное число`);
  }
  if (n > max) throw new InputError(`«${label}» — слишком большое значение`);
  const k = 10 ** decimals;
  return Math.round(n * k) / k;
}

/** Налог: не передан — undefined (поле в БД не меняется). */
function vat(value: unknown, label: string): VatRate | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !(VAT_VALUES as string[]).includes(value)) {
    throw new InputError(`Некорректный налог («${label}»)`);
  }
  return value as VatRate;
}

/** ИНН перевозчика: не передан — undefined (не меняется), пусто — null, иначе 10 или 12 цифр. */
function inn(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  const clean = text(value, "ИНН перевозчика", 20);
  if (clean === null) return null;
  const d = clean.replace(/\s/g, "");
  if (!/^(\d{10}|\d{12})$/.test(d)) throw new InputError("ИНН перевозчика — 10 или 12 цифр");
  return d;
}

const MAX_CITY = 100;

/** Город из адреса «Москва, ул. Складская, 1» → «Москва». */
function cityFromAddress(address: string): string | null {
  return address.split(",")[0].trim().slice(0, MAX_CITY) || null;
}

/** Прицеп: отметка «Есть прицеп» и номер прицепа (не переданы — не меняются). */
function trailer(has: unknown, plate: unknown): { hasTrailer?: boolean; trailerPlate?: string | null } {
  if (has === undefined) {
    return plate === undefined ? {} : { trailerPlate: text(plate, "Номер прицепа", 50) };
  }
  if (typeof has !== "boolean") throw new InputError("Некорректное поле «Прицеп»");
  // Флажок номер не стирает (0.14.3): без прицепа номер просто не показывается
  // и вернётся, если флажок отметить снова.
  return { hasTrailer: has, ...(plate === undefined ? {} : { trailerPlate: text(plate, "Номер прицепа", 50) }) };
}

/** Номер новой заявки: пусто — null (следующий по порядку). */
function orderNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 999_999_999) {
    throw new InputError("Номер заявки — целое число от 1");
  }
  return n;
}

function date(value: unknown, label: string): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InputError(`«${label}» — некорректная дата`);
  }
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new InputError(`«${label}» — некорректная дата`);
  }
  const year = d.getUTCFullYear();
  if (year < 2000 || year > 2100) throw new InputError(`«${label}» — некорректная дата`);
  return d;
}

function parseOrderInput(input: OrderInput): OrderData {
  if (!input || typeof input !== "object") throw new InputError("Пустые данные заявки");
  if (!isOrderStatus(input.status)) throw new InputError("Некорректный статус");

  const loadingAddress = text(input.loadingAddress, "Адрес загрузки");
  const unloadingAddress = text(input.unloadingAddress, "Адрес выгрузки");
  if (!loadingAddress) throw new InputError("Укажите адрес загрузки");
  if (!unloadingAddress) throw new InputError("Укажите адрес выгрузки");

  const loadingDate = date(input.loadingDate, "Дата загрузки");
  const unloadingDate = date(input.unloadingDate, "Дата выгрузки");
  if (loadingDate && unloadingDate && unloadingDate < loadingDate) {
    throw new InputError("Дата выгрузки не может быть раньше даты загрузки");
  }

  return {
    status: input.status,
    loadingAddress,
    unloadingAddress,
    loadingDate,
    unloadingDate,
    cargo: text(input.cargo, "Груз"),
    weightTons: num(input.weightTons, "Вес, т", 100_000),
    volumeM3: num(input.volumeM3, "Объём, м³", 100_000),
    vehicleType: text(input.vehicleType, "Тип кузова"),
    clientRate: num(input.clientRate, "Ставка клиента", MAX_MONEY, 2),
    carrierRate: num(input.carrierRate, "Ставка перевозчика", MAX_MONEY, 2),
    clientVat: vat(input.clientVat, "Заказчик"),
    carrierVat: vat(input.carrierVat, "Перевозчик"),
    carrierName: text(input.carrierName, "Перевозчик"),
    carrierInn: inn(input.carrierInn),
    carrierContact: input.carrierContact === undefined ? undefined : text(input.carrierContact, "Контакт перевозчика"),
    ...trailer(input.hasTrailer, input.trailerPlate),
    loadingCity: input.loadingCity === undefined ? undefined : text(input.loadingCity, "Город загрузки", MAX_CITY),
    unloadingCity: input.unloadingCity === undefined ? undefined : text(input.unloadingCity, "Город выгрузки", MAX_CITY),
    driverName: text(input.driverName, "Водитель"),
    driverPhone: text(input.driverPhone, "Телефон водителя", 50),
    vehiclePlate: text(input.vehiclePlate, "Госномер", 50),
    comment: text(input.comment, "Комментарий", MAX_COMMENT),
  };
}

/** Обязательное текстовое поле (адреса). */
function required(value: unknown, label: string, message: string): string {
  const clean = text(value, label);
  if (!clean) throw new InputError(message);
  return clean;
}

/** Проверка каждого поля, которое можно править на странице заявки. */
const PATCH_FIELDS: { [K in keyof OrderPatch]-?: (v: unknown) => unknown } = {
  loadingAddress: (v) => required(v, "Адрес загрузки", "Укажите адрес загрузки"),
  unloadingAddress: (v) => required(v, "Адрес выгрузки", "Укажите адрес выгрузки"),
  loadingDate: (v) => date(v, "Дата загрузки"),
  unloadingDate: (v) => date(v, "Дата выгрузки"),
  cargo: (v) => text(v, "Груз"),
  weightTons: (v) => num(v, "Вес, т", 100_000),
  volumeM3: (v) => num(v, "Объём, м³", 100_000),
  vehicleType: (v) => text(v, "Тип кузова"),
  clientRate: (v) => num(v, "Ставка клиента", MAX_MONEY, 2),
  carrierRate: (v) => num(v, "Ставка перевозчика", MAX_MONEY, 2),
  clientVat: (v) => vat(v, "Заказчик"),
  carrierVat: (v) => vat(v, "Перевозчик"),
  carrierName: (v) => text(v, "Перевозчик"),
  carrierInn: (v) => inn(v),
  carrierContact: (v) => text(v, "Контакт перевозчика"),
  hasTrailer: (v) => {
    if (typeof v !== "boolean") throw new InputError("Некорректное поле «Прицеп»");
    return v;
  },
  trailerPlate: (v) => text(v, "Номер прицепа", 50),
  loadingCity: (v) => text(v, "Город загрузки", MAX_CITY),
  unloadingCity: (v) => text(v, "Город выгрузки", MAX_CITY),
  driverName: (v) => text(v, "Водитель"),
  driverPhone: (v) => text(v, "Телефон водителя", 50),
  vehiclePlate: (v) => text(v, "Госномер", 50),
  comment: (v) => text(v, "Комментарий", MAX_COMMENT),
};

/** Правка заявки: проверяются только переданные поля; неизвестное поле — ошибка. */
function parseOrderPatch(input: OrderPatch): Partial<OrderData> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new InputError("Пустые данные заявки");
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (!Object.hasOwn(PATCH_FIELDS, key)) throw new InputError("Некорректное поле заявки");
    out[key] = PATCH_FIELDS[key as keyof OrderPatch](value);
  }
  return out as Partial<OrderData>;
}

// ---------------------------------------------------------------------------
// Доступ
// ---------------------------------------------------------------------------

function canAccessLead(session: Session, assignedManagerId: string): boolean {
  return session.role === "ADMIN" || assignedManagerId === session.userId;
}

/** Загружает заявку и проверяет, что текущий пользователь имеет к ней доступ. */
async function loadOwnOrder(
  session: Session,
  id: unknown,
): Promise<{ id: string; leadId: string; number: number; status: string } | string> {
  if (typeof id !== "string" || !id) return "Заявка не найдена";
  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      leadId: true,
      number: true,
      status: true,
      lead: { select: { assignedManagerId: true } },
    },
  });
  if (!order) return "Заявка не найдена";
  if (!canAccessLead(session, order.lead.assignedManagerId)) {
    return "Нет доступа к этой заявке";
  }
  return { id: order.id, leadId: order.leadId, number: order.number, status: order.status };
}

function revalidate(leadId: string) {
  revalidatePath("/orders");
  revalidatePath("/orders/[number]", "page");
  revalidatePath("/clients");
  revalidatePath(`/clients/${leadId}`);
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
}

/** Запись о смене статуса заявки — в чаттер заявки. */
async function logStatusChange(
  tx: Tx,
  authorId: string,
  own: { id: string; leadId: string; number: number; status: string },
  status: string,
) {
  if (own.status === status) return;
  // Запись с orderId: видна только в чаттере заявки, в чаттере лида
  // смены статуса не показываются (0.14, см. lead-feed.ts).
  await logLeadEvent(tx, {
    leadId: own.leadId,
    orderId: own.id,
    authorId,
    changes: [
      {
        field: `Статус заявки №${own.number}`,
        from: orderStatusLabel(own.status),
        to: orderStatusLabel(status),
      },
    ],
  });
}

async function loadDTO(id: string): Promise<OrderDTO> {
  const order = (await prisma.order.findUniqueOrThrow({
    where: { id },
    include: ORDER_INCLUDE,
  })) as unknown as OrderWithRelations;
  return toOrderDTO(order);
}

// ---------------------------------------------------------------------------
// Действия
// ---------------------------------------------------------------------------

/** Создаёт заявку из лида. Доступно ответственному менеджеру лида и Admin. */
export async function createOrder(leadId: string, input: OrderInput): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  if (typeof leadId !== "string" || !leadId) return { ok: false, error: "Выберите лида" };
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { id: true, assignedManagerId: true },
  });
  if (!lead) return { ok: false, error: "Лид не найден" };
  if (!canAccessLead(session, lead.assignedManagerId)) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }

  let data: OrderData;
  let number: number | null;
  try {
    data = parseOrderInput(input);
    number = orderNumber(input?.number);
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    throw e;
  }

  // Заявка и запись в истории лида сохраняются вместе (или не сохраняются вовсе).
  let created: { id: string; number: number };
  try {
    created = await prisma.$transaction(async (tx) => {
      // Номер не указан — следующий по порядку, пропуская занятые вручную.
      let n = number;
      while (n === null) {
        const [row] = await tx.$queryRaw<{ n: number }[]>`
          SELECT nextval(pg_get_serial_sequence('"Order"', 'number'))::int AS n`;
        const taken = await tx.order.findUnique({ where: { number: row.n }, select: { id: true } });
        if (!taken) n = row.n;
      }
      const order = await tx.order.create({
        data: {
          ...data,
          // Город не указан — из адреса («Москва, ул. …» → «Москва»).
          loadingCity: data.loadingCity ?? cityFromAddress(data.loadingAddress),
          unloadingCity: data.unloadingCity ?? cityFromAddress(data.unloadingAddress),
          number: n,
          leadId: lead.id,
          createdById: session.userId,
        },
        select: { id: true, number: true },
      });
      await logLeadEvent(tx, {
        leadId: lead.id,
        authorId: session.userId,
        text: `Создана заявка №${order.number}: ${data.loadingAddress} → ${data.unloadingAddress}`,
      });
      // Первая запись в чаттере самой заявки.
      await logLeadEvent(tx, {
        leadId: lead.id,
        orderId: order.id,
        authorId: session.userId,
        text: `Заявка создана: ${data.loadingAddress} → ${data.unloadingAddress}`,
      });
      return order;
    });
  } catch (e) {
    // Лид удалили, пока заполнялась форма.
    if (isForeignKeyViolation(e)) return { ok: false, error: "Лид не найден — возможно, его удалили" };
    if (isUniqueViolation(e)) {
      return { ok: false, error: number ? `Заявка №${number} уже есть — укажите другой номер` : "Не удалось присвоить номер — попробуйте ещё раз" };
    }
    throw e;
  }

  revalidate(lead.id);
  return { ok: true, order: await loadDTO(created.id) };
}

/**
 * Правка полей заявки со страницы заявки (0.14.5): сохраняются только
 * переданные поля, остальные (и статус) не трогаются.
 */
export async function updateOrder(id: string, input: OrderPatch): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const own = await loadOwnOrder(session, id);
  if (typeof own === "string") return { ok: false, error: own };

  let data: Partial<OrderData>;
  try {
    data = parseOrderPatch(input);
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    throw e;
  }
  if (Object.keys(data).length === 0) return { ok: true, order: await loadDTO(own.id) };

  try {
    await prisma.$transaction(async (tx) => {
      // Меняется одна из дат — сверяем с другой (сохранённой в БД).
      if (data.loadingDate !== undefined || data.unloadingDate !== undefined) {
        const cur = await tx.order.findUniqueOrThrow({
          where: { id: own.id },
          select: { loadingDate: true, unloadingDate: true },
        });
        const from = data.loadingDate !== undefined ? data.loadingDate : cur.loadingDate;
        const to = data.unloadingDate !== undefined ? data.unloadingDate : cur.unloadingDate;
        if (from && to && to < from) {
          throw new InputError("Дата выгрузки не может быть раньше даты загрузки");
        }
      }
      await tx.order.update({ where: { id: own.id }, data });
    });
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    if (isNotFound(e)) return { ok: false, error: ORDER_GONE };
    throw e;
  }
  revalidate(own.leadId);
  return { ok: true, order: await loadDTO(own.id) };
}

/** Быстрая смена статуса (из таблицы или карточки заявки). */
export async function setOrderStatus(id: string, status: OrderStatus): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (!isOrderStatus(status)) return { ok: false, error: "Некорректный статус" };

  const own = await loadOwnOrder(session, id);
  if (typeof own === "string") return { ok: false, error: own };

  try {
    await prisma.$transaction(async (tx) => {
      await tx.order.update({ where: { id: own.id }, data: { status } });
      await logStatusChange(tx, session.userId, own, status);
    });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: ORDER_GONE };
    throw e;
  }
  revalidate(own.leadId);
  return { ok: true, order: await loadDTO(own.id) };
}

/** Смена номера заявки (0.14.1). Номер уникален; запись — в чаттер заявки. */
export async function setOrderNumber(id: string, number: number): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  let n: number | null;
  try {
    n = orderNumber(number);
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    throw e;
  }
  if (n === null) return { ok: false, error: "Укажите номер заявки" };

  const own = await loadOwnOrder(session, id);
  if (typeof own === "string") return { ok: false, error: own };
  if (own.number === n) return { ok: true, order: await loadDTO(own.id) };

  try {
    // В чаттер смена номера не пишется (0.14.2).
    await prisma.order.update({ where: { id: own.id }, data: { number: n } });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `Заявка №${n} уже есть — укажите другой номер` };
    if (isNotFound(e)) return { ok: false, error: ORDER_GONE };
    throw e;
  }
  revalidate(own.leadId);
  return { ok: true, order: await loadDTO(own.id) };
}

export async function deleteOrder(id: string): Promise<SimpleResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const own = await loadOwnOrder(session, id);
  if (typeof own === "string") return { ok: false, error: own };

  // Файлы чаттера заявки удаляются вместе с ней (записи — каскадом, файлы — с диска).
  const files = await prisma.attachment.findMany({ where: { orderId: own.id }, select: { id: true } });
  try {
    await prisma.$transaction(async (tx) => {
      await tx.order.delete({ where: { id: own.id } });
      await logLeadEvent(tx, {
        leadId: own.leadId,
        authorId: session.userId,
        text: `Удалена заявка №${own.number}`,
      });
    });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: ORDER_GONE };
    throw e;
  }
  await removeAttachmentFiles(files.map((f) => f.id));
  revalidate(own.leadId);
  return { ok: true };
}
