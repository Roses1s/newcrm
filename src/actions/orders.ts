"use server";

import { revalidatePath } from "next/cache";
import { logLeadEvent, orderStatusLabel } from "@/lib/lead-events";
import { prisma } from "@/lib/db";
import { isForeignKeyViolation, isNotFound, isUniqueViolation } from "@/lib/prisma-errors";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { InputError } from "@/lib/input";
import { isOrderStatus, VAT_VALUES } from "@/lib/constants";
import { removeAttachmentFiles } from "@/lib/uploads";
import { ORDER_INCLUDE, toOrderDTO } from "@/lib/mappers";
import { MAX_STOPS_PER_KIND, STOP_KINDS, STOP_LABELS, STOP_LIMITS } from "@/lib/order-stops";
import { ensureCarrier } from "@/lib/carriers-data";
import { resolveStopCity } from "@/lib/cities-data";
import { APP_TZ_OFFSET_MIN, crmMoment, dayKeyOf, todayKey } from "@/lib/utils";
import type {
  OrderDTO,
  OrderInput,
  OrderPatch,
  OrderStatus,
  OrderStopInput,
  OrderStopKind,
  OrderStopPatch,
  VatRate,
} from "@/lib/types";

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
  carrierEmail?: string | null;
  hasTrailer?: boolean;
  trailerPlate?: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehiclePlate: string | null;
  comment: string | null;
};


/** Поля перевозчика в заявке — при их изменении обновляется справочник (0.17.2). */
const CARRIER_FIELDS = ["carrierName", "carrierInn", "carrierContact", "carrierEmail"] as const;
const CARRIER_SELECT = { carrierName: true, carrierInn: true, carrierContact: true, carrierEmail: true } as const;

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

/** E-mail перевозчика (0.15.4): не передан — undefined, пусто — null; в нижнем регистре. */
function carrierEmail(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  const clean = text(value, "E-mail перевозчика", 254);
  if (clean === null) return null;
  const email = clean.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new InputError("Некорректный e-mail перевозчика");
  return email;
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

const ORDER_TIME_FUTURE = "Дата и время заявки не могут быть позже текущего момента";

/**
 * «Дата заявки» (0.15.1; время — 0.19.14): день «YYYY-MM-DD» и, по желанию,
 * время «ЧЧ:ММ» по времени CRM (Челябинск).
 * - Время указано — ровно оно (секунды — 0); не позже текущего момента.
 * - Время не указано — время суток из `keepTimeOf` (при создании — текущее,
 *   при правке — прежнее), чтобы порядок заявок одного дня не путался; если
 *   так получилось позже текущего момента (сегодняшний день) — текущий момент.
 * День не позже сегодня. Пустой день — null (при создании — «сейчас»).
 */
function orderDateFrom(value: unknown, time: unknown, keepTimeOf: Date): Date | null {
  const day = date(value, "Дата создания");
  if (!day) return null;
  const key = day.toISOString().slice(0, 10);
  if (key > todayKey()) throw new InputError("Дата создания не может быть позже сегодняшней");
  const now = new Date();
  if (time !== undefined && time !== null && time !== "") {
    if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new InputError("Некорректное время заявки — ЧЧ:ММ");
    }
    const at = crmMoment(key, time);
    if (at > now) throw new InputError(ORDER_TIME_FUTURE);
    return at;
  }
  if (key === dayKeyOf(keepTimeOf)) return keepTimeOf;
  const crmTime = new Date(keepTimeOf.getTime() + APP_TZ_OFFSET_MIN * 60_000).toISOString().slice(11, 23); // «14:05:12.345»
  const at = crmMoment(key, crmTime);
  return at > now ? now : at;
}

/** Следующий свободный номер заявки (занятые вручную номера пропускаются). */
async function nextOrderNumber(tx: Tx): Promise<number> {
  for (;;) {
    const [row] = await tx.$queryRaw<{ n: number }[]>`
      SELECT nextval(pg_get_serial_sequence('"Order"', 'number'))::int AS n`;
    const taken = await tx.order.findUnique({ where: { number: row.n }, select: { id: true } });
    if (!taken) return row.n;
  }
}

function parseOrderInput(input: OrderInput): OrderData {
  if (!input || typeof input !== "object") throw new InputError("Пустые данные заявки");
  if (!isOrderStatus(input.status)) throw new InputError("Некорректный статус");

  const loadingDate = date(input.loadingDate, "Дата загрузки");
  const unloadingDate = date(input.unloadingDate, "Дата выгрузки");
  if (loadingDate && unloadingDate && unloadingDate < loadingDate) {
    throw new InputError("Дата выгрузки не может быть раньше даты загрузки");
  }

  return {
    status: input.status,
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
    carrierEmail: carrierEmail(input.carrierEmail),
    ...trailer(input.hasTrailer, input.trailerPlate),
    driverName: text(input.driverName, "Водитель"),
    driverPhone: text(input.driverPhone, "Телефон водителя", 50),
    vehiclePlate: text(input.vehiclePlate, "Госномер", 50),
    comment: text(input.comment, "Комментарий", MAX_COMMENT),
  };
}

// ---------------------------------------------------------------------------
// Точки маршрута (0.15.0)
// ---------------------------------------------------------------------------

type StopData = { city: string | null; cityId: string | null; street: string | null; contact: string | null };
/** Поля точки из формы: `cityId` — выбор из подсказок, ещё не проверенный. */
type StopFields = Partial<StopData>;

function isStopKind(value: unknown): value is OrderStopKind {
  return typeof value === "string" && (STOP_KINDS as string[]).includes(value);
}

/** Поля точки (правка: только переданные; при создании — все). */
function parseStopFields(input: unknown, kind: OrderStopKind): StopFields {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new InputError("Некорректная точка маршрута");
  const l = STOP_LABELS[kind];
  const out: StopFields = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (key === "city") out.city = text(value, l.city, STOP_LIMITS.city);
    else if (key === "cityId") {
      // Город справочника (0.18.0): id из подсказок или null — ввод вручную.
      if (value !== null && (typeof value !== "string" || value.length > 64)) throw new InputError("Некорректный город");
      out.cityId = value || null;
    } else if (key === "street") out.street = text(value, l.street, STOP_LIMITS.street);
    else if (key === "contact") out.contact = text(value, l.contact, STOP_LIMITS.contact);
    else throw new InputError("Некорректное поле точки маршрута");
  }
  // Город справочника меняется только вместе с текстом города.
  if (out.cityId !== undefined && out.city === undefined) throw new InputError("Некорректный город");
  return out;
}

/** Точки одного вида при создании заявки: хотя бы одна, у первой — город. */
function parseStops(input: OrderStopInput[] | undefined, kind: OrderStopKind): StopData[] {
  const message = kind === "LOADING" ? "Укажите город загрузки" : "Укажите город выгрузки";
  if (!Array.isArray(input) || input.length === 0) throw new InputError(message);
  if (input.length > MAX_STOPS_PER_KIND) throw new InputError(`Не больше ${MAX_STOPS_PER_KIND} точек`);
  const stops = input.map((x) => ({ city: null, cityId: null, street: null, contact: null, ...parseStopFields(x, kind) }));
  if (!stops[0].city) throw new InputError(message);
  return stops;
}

/** Город точки — со справочником городов (0.18.0): выбранный или однозначный. */
async function withCity<T extends StopFields>(stop: T): Promise<T> {
  if (stop.city === undefined) return stop;
  return { ...stop, ...(await resolveStopCity(prisma, stop.city ?? null, stop.cityId)) };
}

/** Проверка каждого поля, которое можно править на странице заявки. */
const PATCH_FIELDS: { [K in keyof OrderPatch]-?: (v: unknown) => unknown } = {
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
  carrierEmail: (v) => carrierEmail(v),
  hasTrailer: (v) => {
    if (typeof v !== "boolean") throw new InputError("Некорректное поле «Прицеп»");
    return v;
  },
  trailerPlate: (v) => text(v, "Номер прицепа", 50),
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

/**
 * Доступ к заявкам лида: Admin или ответственный. Заявки клиента в отказе
 * (0.19.1, менеджера нет) — только Admin; новые заявки такому клиенту не
 * создаются (см. REFUSED_NO_ORDERS).
 */
function canAccessLead(session: Session, assignedManagerId: string | null): boolean {
  return session.role === "ADMIN" || (assignedManagerId !== null && assignedManagerId === session.userId);
}

const REFUSED_NO_ORDERS = "Клиент в отказе — сначала нажмите «Взять себе» на его карточке";

/** Загружает заявку и проверяет, что текущий пользователь имеет к ней доступ. */
async function loadOwnOrder(
  session: Session,
  id: unknown,
): Promise<{ id: string; leadId: string; number: number; status: string; refused: boolean } | string> {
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
  return {
    id: order.id,
    leadId: order.leadId,
    number: order.number,
    status: order.status,
    refused: order.lead.assignedManagerId === null,
  };
}

function revalidate(leadId: string) {
  revalidatePath("/orders");
  revalidatePath("/orders/[number]", "page");
  revalidatePath("/clients");
  revalidatePath("/carriers");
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
  const order = await prisma.order.findUniqueOrThrow({
    where: { id },
    include: ORDER_INCLUDE,
  });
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
  if (lead.assignedManagerId === null) return { ok: false, error: REFUSED_NO_ORDERS };
  if (!canAccessLead(session, lead.assignedManagerId)) {
    return { ok: false, error: "Нет доступа к этому лиду" };
  }

  let data: OrderData;
  let number: number | null;
  let createdAt: Date | null;
  let loading: StopData[];
  let unloading: StopData[];
  try {
    data = parseOrderInput(input);
    loading = parseStops(input.loadingStops, "LOADING");
    unloading = parseStops(input.unloadingStops, "UNLOADING");
    number = orderNumber(input?.number);
    createdAt = orderDateFrom(input.createdAt, input.createdTime, new Date());
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    throw e;
  }
  loading = await Promise.all(loading.map(withCity));
  unloading = await Promise.all(unloading.map(withCity));

  // Выбор номера и создание заявки с точками — одной транзакцией.
  let created: { id: string; number: number };
  try {
    created = await prisma.$transaction(async (tx) => {
      // Номер не указан — следующий по порядку, пропуская занятые вручную.
      const n = number ?? (await nextOrderNumber(tx));
      const order = await tx.order.create({
        data: {
          ...data,
          number: n,
          ...(createdAt ? { orderDate: createdAt } : {}),
          leadId: lead.id,
          createdById: session.userId,
          stops: {
            create: [
              ...loading.map((s, position) => ({ ...s, kind: "LOADING" as const, position })),
              ...unloading.map((s, position) => ({ ...s, kind: "UNLOADING" as const, position })),
            ],
          },
        },
        select: { id: true, number: true },
      });
      // Записи «заявка создана» в чаттер лида и заявки не пишутся (0.15.2).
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

  // Новый перевозчик — в справочник (0.17.2).
  await ensureCarrier(data);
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
  // Изменились данные перевозчика — новый перевозчик попадает в справочник (0.17.2).
  if (CARRIER_FIELDS.some((f) => data[f] !== undefined)) {
    const cur = await prisma.order.findUnique({ where: { id: own.id }, select: CARRIER_SELECT });
    if (cur) await ensureCarrier(cur);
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

/**
 * Смена «Даты заявки» со страницы заявки (0.15.1): день по времени CRM, не
 * позже сегодня. Время «ЧЧ:ММ» (0.19.14) — по желанию: указано — ставится оно
 * (не позже текущего момента), нет — время суток остаётся прежним. В чаттер не
 * пишется (как и смена номера).
 */
export async function setOrderCreatedAt(id: string, day: string, time?: string | null): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const own = await loadOwnOrder(session, id);
  if (typeof own === "string") return { ok: false, error: own };
  const current = await prisma.order.findUnique({ where: { id: own.id }, select: { orderDate: true } });
  if (!current) return { ok: false, error: ORDER_GONE };

  let createdAt: Date | null;
  try {
    createdAt = orderDateFrom(day, time, current.orderDate);
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    throw e;
  }
  if (!createdAt) return { ok: false, error: "Укажите дату создания" };
  if (createdAt.getTime() === current.orderDate.getTime()) return { ok: true, order: await loadDTO(own.id) };

  try {
    await prisma.order.update({ where: { id: own.id }, data: { orderDate: createdAt } });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: ORDER_GONE };
    throw e;
  }
  revalidate(own.leadId);
  return { ok: true, order: await loadDTO(own.id) };
}

/**
 * Копия заявки (0.15.3, кнопка «Копировать заявку» на странице заявки):
 * тот же клиент, все поля и точки маршрута; новый номер — следующий по
 * порядку, дата создания — сейчас, статус «Новая». Чаттер и файлы не
 * копируются, в чаттеры ничего не пишется.
 */
export async function copyOrder(id: string): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };

  const own = await loadOwnOrder(session, id);
  if (typeof own === "string") return { ok: false, error: own };
  if (own.refused) return { ok: false, error: REFUSED_NO_ORDERS };
  const src = await prisma.order.findUnique({
    where: { id: own.id },
    include: { stops: { orderBy: [{ kind: "asc" }, { position: "asc" }, { id: "asc" }] } },
  });
  if (!src) return { ok: false, error: ORDER_GONE };

  let created: { id: string };
  try {
    created = await prisma.$transaction(async (tx) =>
      tx.order.create({
        data: {
          number: await nextOrderNumber(tx),
          status: "NEW",
          leadId: src.leadId,
          createdById: session.userId,
          loadingDate: src.loadingDate,
          unloadingDate: src.unloadingDate,
          cargo: src.cargo,
          weightTons: src.weightTons,
          volumeM3: src.volumeM3,
          vehicleType: src.vehicleType,
          clientRate: src.clientRate,
          carrierRate: src.carrierRate,
          clientVat: src.clientVat,
          carrierVat: src.carrierVat,
          carrierName: src.carrierName,
          carrierInn: src.carrierInn,
          carrierContact: src.carrierContact,
          carrierEmail: src.carrierEmail,
          hasTrailer: src.hasTrailer,
          trailerPlate: src.trailerPlate,
          driverName: src.driverName,
          driverPhone: src.driverPhone,
          vehiclePlate: src.vehiclePlate,
          comment: src.comment,
          stops: {
            create: src.stops.map((s) => ({
              kind: s.kind,
              position: s.position,
              city: s.city,
              cityId: s.cityId,
              street: s.street,
              contact: s.contact,
            })),
          },
        },
        select: { id: true },
      }),
    );
  } catch (e) {
    // Лид удалили, пока копировали.
    if (isForeignKeyViolation(e)) return { ok: false, error: "Лид не найден — возможно, его удалили" };
    if (isUniqueViolation(e)) return { ok: false, error: "Не удалось присвоить номер — попробуйте ещё раз" };
    throw e;
  }

  await ensureCarrier(src);
  revalidate(own.leadId);
  return { ok: true, order: await loadDTO(created.id) };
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
  await audit("удалена заявка", { id: own.id, number: own.number, leadId: own.leadId, files: files.length || null });
  revalidate(own.leadId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Точки маршрута на странице заявки (0.15.0)
// ---------------------------------------------------------------------------

/**
 * Блокирует строку заявки до конца транзакции: параллельные добавления и
 * удаления точек выполняются по очереди (не останется заявки без точек).
 */
async function lockOrder(tx: Tx, orderId: string) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
}

/** Загружает точку маршрута и проверяет доступ к её заявке. */
async function loadOwnStop(session: Session, stopId: unknown) {
  if (typeof stopId !== "string" || !stopId) return "Точка маршрута не найдена";
  const stop = await prisma.orderStop.findUnique({
    where: { id: stopId },
    select: { id: true, kind: true, orderId: true, order: { select: { leadId: true, lead: { select: { assignedManagerId: true } } } } },
  });
  if (!stop) return "Точка маршрута не найдена — обновите страницу";
  if (!canAccessLead(session, stop.order.lead.assignedManagerId)) return "Нет доступа к этой заявке";
  return { id: stop.id, kind: stop.kind as OrderStopKind, orderId: stop.orderId, leadId: stop.order.leadId };
}

/** «+ Добавить город»: новая пустая точка в конце загрузки или выгрузки. */
export async function addOrderStop(orderId: string, kind: OrderStopKind): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (!isStopKind(kind)) return { ok: false, error: "Некорректная точка маршрута" };
  const own = await loadOwnOrder(session, orderId);
  if (typeof own === "string") return { ok: false, error: own };

  try {
    await prisma.$transaction(async (tx) => {
      await lockOrder(tx, own.id);
      const rows = await tx.orderStop.findMany({ where: { orderId: own.id, kind }, select: { position: true } });
      if (rows.length >= MAX_STOPS_PER_KIND) throw new InputError(`Не больше ${MAX_STOPS_PER_KIND} точек`);
      const position = rows.length ? Math.max(...rows.map((r) => r.position)) + 1 : 0;
      await tx.orderStop.create({ data: { orderId: own.id, kind, position } });
    });
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    if (isForeignKeyViolation(e)) return { ok: false, error: ORDER_GONE };
    throw e;
  }
  revalidate(own.leadId);
  return { ok: true, order: await loadDTO(own.id) };
}

/** Правка точки: город, улица, ответственный — только переданные поля. */
export async function updateOrderStop(stopId: string, input: OrderStopPatch): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const stop = await loadOwnStop(session, stopId);
  if (typeof stop === "string") return { ok: false, error: stop };

  let data: StopFields;
  try {
    data = parseStopFields(input, stop.kind);
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    throw e;
  }
  data = await withCity(data);
  if (Object.keys(data).length > 0) {
    try {
      await prisma.orderStop.update({ where: { id: stop.id }, data });
    } catch (e) {
      if (isNotFound(e)) return { ok: false, error: "Точка маршрута не найдена — обновите страницу" };
      throw e;
    }
    revalidate(stop.leadId);
  }
  return { ok: true, order: await loadDTO(stop.orderId) };
}

/** Удаление точки. Хотя бы одна точка загрузки и одна выгрузки остаются. */
export async function deleteOrderStop(stopId: string): Promise<OrderResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const stop = await loadOwnStop(session, stopId);
  if (typeof stop === "string") return { ok: false, error: stop };

  try {
    await prisma.$transaction(async (tx) => {
      await lockOrder(tx, stop.orderId);
      const count = await tx.orderStop.count({ where: { orderId: stop.orderId, kind: stop.kind } });
      if (count <= 1) {
        throw new InputError(
          stop.kind === "LOADING" ? "Должна остаться хотя бы одна точка загрузки" : "Должна остаться хотя бы одна точка выгрузки",
        );
      }
      await tx.orderStop.delete({ where: { id: stop.id } });
    });
  } catch (e) {
    if (e instanceof InputError) return { ok: false, error: e.message };
    if (isNotFound(e)) return { ok: false, error: "Точка маршрута не найдена — обновите страницу" };
    throw e;
  }
  revalidate(stop.leadId);
  return { ok: true, order: await loadDTO(stop.orderId) };
}
