"use server";

// Справочник городов: подсказки в полях города (0.18.0) и экран «Города»
// (0.18.1), города из подсказок DaData (0.18.2). Справочник общий; объединять написания, добавлять свои места,
// менять и удалять их может любой пользователь (решение 4б). Города
// начального списка (и из DaData) не меняются и не удаляются. Объединение и
// переименование меняют текст города в заявках (решение 1а); журнала нет (2б),
// запоминается только другое написание («Питер» → Санкт-Петербург).

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { InputError } from "@/lib/input";
import { getCityOptions } from "@/lib/cities-data";
import { dadata } from "@/lib/dadata";
import { isNotFound, isUniqueViolation } from "@/lib/prisma-errors";
import { STOP_LIMITS } from "@/lib/order-stops";
import { cityKey, cityLabel } from "../../prisma/cities-core";
import type { CityOption } from "@/lib/types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type CityInput = { name: string; region: string };

const GONE = "Город не найден — обновите страницу";
const SEED_LOCKED = "Город из начального списка или DaData менять нельзя — только свои места";
const DADATA_STALE = "Подсказка DaData устарела — введите название ещё раз";
const MAX_REGION = 100;


/** Города справочника для подсказок (загружаются при первом фокусе поля). */
export async function listCityOptions(): Promise<Result<{ cities: CityOption[] }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  return { ok: true, cities: await getCityOptions() };
}

function refresh() {
  revalidatePath("/cities");
  revalidatePath("/orders", "layout");
  revalidatePath("/carriers", "layout");
}

/** Название и регион своего места: «г. Шушары» → «Шушары»; регион — по желанию. */
function parseInput(input: unknown): { name: string; nameKey: string; region: string | null } {
  if (!input || typeof input !== "object") throw new InputError("Некорректные данные");
  const { name, region } = input as Record<string, unknown>;
  if (typeof name !== "string" || (region !== undefined && region !== null && typeof region !== "string")) {
    throw new InputError("Некорректные данные");
  }
  const clean = cityLabel(name);
  if (!clean) throw new InputError("Укажите название");
  if (clean.length > STOP_LIMITS.city) throw new InputError(`Название — не длиннее ${STOP_LIMITS.city} символов`);
  const reg = typeof region === "string" ? region.replace(/\s+/g, " ").trim() : "";
  if (reg.length > MAX_REGION) throw new InputError(`Регион — не длиннее ${MAX_REGION} символов`);
  return { name: clean, nameKey: cityKey(clean), region: reg || null };
}

const sameRegion = (a: string | null, b: string | null) => (a ?? "").toLowerCase().replace(/ё/g, "е") === (b ?? "").toLowerCase().replace(/ё/g, "е");

/** Такое же место уже есть (то же название и регион) или это чужое другое написание. */
async function checkDuplicate(tx: Tx, data: { name: string; nameKey: string; region: string | null }, exceptId?: string) {
  const same = await tx.city.findMany({ where: { nameKey: data.nameKey, NOT: exceptId ? { id: exceptId } : undefined }, select: { name: true, region: true } });
  const dup = same.find((c) => sameRegion(c.region, data.region));
  if (dup) throw new InputError(`«${dup.name}»${dup.region ? ` (${dup.region})` : ""} уже есть в справочнике`);
  const alias = await tx.cityAlias.findUnique({ where: { nameKey: data.nameKey }, select: { cityId: true, city: { select: { name: true } } } });
  if (alias && alias.cityId !== exceptId) {
    throw new InputError(`«${data.name}» — другое написание города «${alias.city.name}». Если это другое место, сначала удалите написание у города`);
  }
}

/** Точки без города справочника с этим написанием (cityKey). Сравнение — в JS: lower() в Postgres не везде понимает кириллицу. */
async function unlinkedStops(tx: Tx, key: string) {
  const stops = await tx.orderStop.findMany({ where: { cityId: null, city: { not: null } }, select: { id: true, city: true, orderId: true } });
  return stops.filter((s) => cityKey(s.city) === key);
}

/** Самое частое написание среди точек (как в строке экрана «Города»). */
function commonText(stops: { city: string | null }[]): string {
  const freq = new Map<string, number>();
  for (const s of stops) {
    const t = cityLabel(s.city);
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  return [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** Связать точки с городом: текст — как в справочнике. Возвращает число заявок. */
async function linkStops(tx: Tx, stops: { id: string; orderId: string }[], city: { id: string; name: string }) {
  if (!stops.length) return 0;
  await tx.orderStop.updateMany({ where: { id: { in: stops.map((s) => s.id) } }, data: { cityId: city.id, city: city.name } });
  return new Set(stops.map((s) => s.orderId)).size;
}

/**
 * Запомнить другое написание города. Не запоминается, если оно совпадает с
 * названием какого-либо города справочника (это название и так находится, а
 * у неоднозначного «Кировск» связь выбирают из подсказок).
 */
async function rememberAlias(tx: Tx, key: string, name: string, cityId: string) {
  if (!key || (await tx.city.count({ where: { nameKey: key } })) > 0) return;
  await tx.cityAlias.upsert({ where: { nameKey: key }, create: { nameKey: key, name, cityId }, update: { cityId } });
}

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof InputError) return { ok: false, error: e.message };
  if (isNotFound(e)) return { ok: false, error: GONE };
  if (isUniqueViolation(e)) return { ok: false, error: "Справочник только что изменился — обновите страницу" };
  throw e;
}

/**
 * «Объединить с…» для написания не из справочника: во всех заявках текст
 * заменяется на название города, точки связываются с ним; написание
 * запоминается. Возвращает число изменённых заявок.
 */
export async function mergeCitySpelling(key: string, cityId: string): Promise<Result<{ count: number }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof key !== "string" || !key || typeof cityId !== "string" || !cityId) return { ok: false, error: "Некорректные данные" };
  try {
    const count = await prisma.$transaction(async (tx) => {
      const city = await tx.city.findUnique({ where: { id: cityId }, select: { id: true, name: true } });
      if (!city) throw new InputError(GONE);
      const stops = await unlinkedStops(tx, key);
      if (!stops.length) throw new InputError("Заявок с таким написанием уже нет — обновите страницу");
      const name = commonText(stops);
      const n = await linkStops(tx, stops, city);
      await rememberAlias(tx, key, name, city.id);
      return n;
    });
    refresh();
    return { ok: true, count };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Город из подсказки DaData (0.18.2), выбранный в поле города: сохраняется в
 * справочник (источник DADATA — не меняется и не удаляется, как начальный
 * список) и сразу возвращается для подсказок. Данные берутся из показанной
 * сервером подсказки, не из браузера. Уже есть (тот же код ФИАС или то же
 * название с тем же регионом) — возвращается имеющийся. Старые заявки сами
 * не связываются: «Октябрьский» в них может быть другим посёлком.
 */
export async function addDadataCity(fiasId: string): Promise<Result<{ city: CityOption }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof fiasId !== "string" || !fiasId || fiasId.length > 100) return { ok: false, error: "Некорректные данные" };
  const select = { id: true, name: true, region: true, population: true, aliases: { select: { name: true } } } as const;
  const option = (c: { id: string; name: string; region: string | null; population: number | null; aliases: { name: string }[] }): CityOption => ({
    ...c,
    aliases: c.aliases.map((a) => a.name),
  });
  const existing = await prisma.city.findUnique({ where: { fiasId }, select });
  if (existing) return { ok: true, city: option(existing) };
  const d = dadata().picked(fiasId);
  if (!d) return { ok: false, error: DADATA_STALE };
  try {
    const city = await prisma.$transaction(async (tx) => {
      const nameKey = cityKey(d.name);
      const same = await tx.city.findMany({ where: { nameKey }, select });
      const dup = same.find((c) => sameRegion(c.region, d.region));
      if (dup) return dup;
      await checkDuplicate(tx, { name: d.name, nameKey, region: d.region });
      return tx.city.create({
        data: { name: d.name, nameKey, region: d.region, fiasId, lat: d.lat, lon: d.lon, source: "DADATA" },
        select,
      });
    });
    refresh();
    return { ok: true, city: option(city) };
  } catch (e) {
    if (isUniqueViolation(e)) {
      const again = await prisma.city.findUnique({ where: { fiasId }, select });
      if (again) return { ok: true, city: option(again) };
    }
    return fail(e);
  }
}

/**
 * «Добавить место» и «Добавить в справочник»: своё место (название, регион).
 * `fromKey` — написание, из которого добавляют: его заявки связываются с
 * новым местом (и, если название поправили, написание запоминается). Без
 * него с местом связываются заявки, где название совпало однозначно.
 * `fiasId` (0.18.2) — место выбрано из подсказки DaData: название, регион и
 * координаты — из подсказки, источник DADATA.
 */
export async function createCity(input: CityInput, fromKey?: string, fiasId?: string): Promise<Result<{ id: string; count: number }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (fromKey !== undefined && fromKey !== null && (typeof fromKey !== "string" || !fromKey)) return { ok: false, error: "Некорректные данные" };
  if (fiasId !== undefined && fiasId !== null && (typeof fiasId !== "string" || !fiasId || fiasId.length > 100)) return { ok: false, error: "Некорректные данные" };
  try {
    const res = await prisma.$transaction(async (tx) => {
      const d = fiasId ? dadata().picked(fiasId) : null;
      if (fiasId && !d) throw new InputError(DADATA_STALE);
      const data = d ? parseInput({ name: d.name, region: d.region ?? "" }) : parseInput(input);
      if (fiasId) {
        const had = await tx.city.findUnique({ where: { fiasId }, select: { name: true, region: true } });
        if (had) throw new InputError(`«${had.name}»${had.region ? ` (${had.region})` : ""} уже есть в справочнике`);
      }
      await checkDuplicate(tx, data);
      const city = await tx.city.create({
        data: d ? { ...data, fiasId, lat: d.lat, lon: d.lon, source: "DADATA" } : { ...data, source: "MANUAL" },
        select: { id: true, name: true },
      });
      let count = 0;
      if (fromKey) {
        const stops = await unlinkedStops(tx, fromKey);
        count = await linkStops(tx, stops, city);
        if (fromKey !== data.nameKey && stops.length) await rememberAlias(tx, fromKey, commonText(stops), city.id);
      } else if ((await tx.city.count({ where: { nameKey: data.nameKey } })) === 1) {
        count = await linkStops(tx, await unlinkedStops(tx, data.nameKey), city);
      }
      return { id: city.id, count };
    });
    refresh();
    return { ok: true, ...res };
  } catch (e) {
    return fail(e);
  }
}

/** Изменить своё место: при новом названии текст меняется во всех его заявках. */
export async function updateCity(id: string, input: CityInput): Promise<Result<{ count: number }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof id !== "string" || !id) return { ok: false, error: GONE };
  try {
    const count = await prisma.$transaction(async (tx) => {
      const city = await tx.city.findUnique({ where: { id }, select: { source: true } });
      if (!city) throw new InputError(GONE);
      if (city.source !== "MANUAL") throw new InputError(SEED_LOCKED);
      const data = parseInput(input);
      await checkDuplicate(tx, data, id);
      await tx.city.update({ where: { id }, data });
      // Написание, ставшее названием, больше не нужно.
      await tx.cityAlias.deleteMany({ where: { nameKey: data.nameKey } });
      const stops = await tx.orderStop.findMany({ where: { cityId: id }, select: { orderId: true, city: true } });
      const changed = stops.filter((s) => s.city !== data.name);
      if (changed.length) await tx.orderStop.updateMany({ where: { cityId: id }, data: { city: data.name } });
      return new Set(changed.map((s) => s.orderId)).size;
    });
    refresh();
    return { ok: true, count };
  } catch (e) {
    return fail(e);
  }
}

/** Удалить своё место — только если его нет ни в одной заявке. */
export async function deleteCity(id: string): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof id !== "string" || !id) return { ok: false, error: GONE };
  try {
    const name = await prisma.$transaction(async (tx) => {
      const city = await tx.city.findUnique({ where: { id }, select: { name: true, source: true } });
      if (!city) throw new InputError(GONE);
      if (city.source !== "MANUAL") throw new InputError(SEED_LOCKED);
      const used = await tx.orderStop.findMany({ where: { cityId: id }, select: { orderId: true }, distinct: ["orderId"] });
      if (used.length) throw new InputError(`Место есть в заявках (${used.length}) — сначала объедините его с другим городом`);
      await tx.city.delete({ where: { id } });
      return city.name;
    });
    await audit("удалён город", { id, name });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Объединить своё место с другим городом справочника (например, дубль с
 * настоящим): его заявки переходят к городу (текст — как у города), его
 * написания и название запоминаются у города, место удаляется.
 */
export async function mergeCity(fromId: string, toId: string): Promise<Result<{ count: number }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof fromId !== "string" || typeof toId !== "string" || !fromId || !toId) return { ok: false, error: GONE };
  if (fromId === toId) return { ok: false, error: "Выберите другой город" };
  try {
    let names = { from: "", to: "" };
    const count = await prisma.$transaction(async (tx) => {
      const [from, to] = await Promise.all([
        tx.city.findUnique({ where: { id: fromId }, select: { id: true, name: true, nameKey: true, source: true } }),
        tx.city.findUnique({ where: { id: toId }, select: { id: true, name: true, nameKey: true } }),
      ]);
      if (!from || !to) throw new InputError(GONE);
      if (from.source !== "MANUAL") throw new InputError("Город из начального списка или DaData не объединяется — объедините с ним своё место");
      const stops = await tx.orderStop.findMany({ where: { cityId: from.id }, select: { id: true, orderId: true } });
      await tx.orderStop.updateMany({ where: { cityId: from.id }, data: { cityId: to.id, city: to.name } });
      await tx.cityAlias.updateMany({ where: { cityId: from.id }, data: { cityId: to.id } });
      await tx.cityAlias.deleteMany({ where: { nameKey: to.nameKey } });
      await tx.city.delete({ where: { id: from.id } });
      await rememberAlias(tx, from.nameKey, from.name, to.id);
      names = { from: from.name, to: to.name };
      return new Set(stops.map((s) => s.orderId)).size;
    });
    await audit("город объединён и удалён", { id: fromId, name: names.from, into: names.to, intoId: toId, orders: count });
    refresh();
    return { ok: true, count };
  } catch (e) {
    return fail(e);
  }
}

/** Забыть другое написание: новые заявки с ним больше не связываются сами. Старые не меняются. */
export async function deleteCityAlias(id: string): Promise<Result> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  if (typeof id !== "string" || !id) return { ok: false, error: "Написание не найдено — обновите страницу" };
  try {
    const alias = await prisma.cityAlias.delete({ where: { id }, select: { name: true, cityId: true } });
    await audit("удалено написание города", { id, name: alias.name, cityId: alias.cityId });
  } catch (e) {
    if (isNotFound(e)) return { ok: false, error: "Написание не найдено — обновите страницу" };
    throw e;
  }
  refresh();
  return { ok: true };
}
