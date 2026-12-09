"use server";

// Справочник перевозчиков (0.17.2). Общий для всех; добавлять, править и
// удалять может любой пользователь (решение В1). Заявки хранят свою копию
// данных перевозчика — правка и удаление записи справочника их не меняют.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getCarrierOptions } from "@/lib/carriers-data";
import { isNotFound, isUniqueViolation } from "@/lib/prisma-errors";
import { carrierNameKey } from "../../prisma/carriers-core";
import type { CarrierOption } from "@/lib/types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export type CarrierInput = { name: string; inn: string; contact: string; email: string };

const GONE = "Перевозчик не найден — возможно, его уже удалили";

function str(v: unknown): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

/** Проверка полей; ответ — данные для БД или текст ошибки. */
function parse(input: CarrierInput): { name: string; nameKey: string; inn: string | null; contact: string | null; email: string | null } | string {
  const name = str(input?.name);
  if (!name) return "Укажите название перевозчика";
  if (name.length > 300) return "Название — не длиннее 300 символов";
  const inn = str(input?.inn).replace(/\s/g, "");
  if (inn && !/^(\d{10}|\d{12})$/.test(inn)) return "ИНН перевозчика — 10 или 12 цифр";
  const contact = str(input?.contact);
  if (contact.length > 300) return "Контакт — не длиннее 300 символов";
  const email = str(input?.email).toLowerCase();
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return "Некорректный e-mail перевозчика";
  return { name, nameKey: carrierNameKey(name), inn: inn || null, contact: contact || null, email: email || null };
}

/** Повтор: тот же ИНН — всегда; без ИНН — то же название у другой записи без ИНН. */
async function duplicateError(data: { name: string; nameKey: string; inn: string | null }, exceptId?: string) {
  const other = await prisma.carrier.findFirst({
    where: {
      ...(exceptId ? { id: { not: exceptId } } : {}),
      ...(data.inn ? { inn: data.inn } : { nameKey: data.nameKey, inn: null }),
    },
    select: { name: true },
  });
  if (!other) return null;
  return data.inn
    ? `Перевозчик с ИНН ${data.inn} уже есть в справочнике — «${other.name}»`
    : `Перевозчик «${other.name}» без ИНН уже есть в справочнике`;
}

function revalidate() {
  revalidatePath("/carriers");
}

/** Список для подсказок в форме заявки (загружается при первом вводе). */
export async function listCarrierOptions(): Promise<Result<{ carriers: CarrierOption[] }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  return { ok: true, carriers: await getCarrierOptions() };
}

export async function createCarrier(input: CarrierInput): Promise<Result<{ id: string }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  const data = parse(input);
  if (typeof data === "string") return { ok: false, error: data };
  const dup = await duplicateError(data);
  if (dup) return { ok: false, error: dup };
  try {
    const c = await prisma.carrier.create({ data, select: { id: true } });
    revalidate();
    return { ok: true, id: c.id };
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: `Перевозчик с ИНН ${data.inn} уже есть в справочнике` };
    throw e;
  }
}

export async function updateCarrier(id: string, input: CarrierInput): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof id !== "string" || !id) return { ok: false, error: GONE };
  const data = parse(input);
  if (typeof data === "string") return { ok: false, error: data };
  const dup = await duplicateError(data, id);
  if (dup) return { ok: false, error: dup };
  try {
    await prisma.carrier.update({ where: { id }, data });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: GONE };
    if (isUniqueViolation(e)) return { ok: false, error: `Перевозчик с ИНН ${data.inn} уже есть в справочнике` };
    throw e;
  }
  revalidate();
  return { ok: true };
}

export async function deleteCarrier(id: string): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof id !== "string" || !id) return { ok: false, error: GONE };
  let gone: { name: string; inn: string | null };
  try {
    gone = await prisma.carrier.delete({ where: { id }, select: { name: true, inn: true } });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: GONE };
    throw e;
  }
  await audit("удалён перевозчик", { id, name: gone.name, inn: gone.inn });
  revalidate();
  return { ok: true };
}
