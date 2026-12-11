// Подсказки DaData: города (0.18.2) и компании по ИНН или названию (0.18.3) —
// разбор ответа и клиент с кэшем, общим суточным потолком и паузой после
// отказа (DaData считает запросы всех подсказок вместе). Без `server-only` и без чтения окружения —
// для unit-тестов; на сервере клиент создаётся в `@/lib/dadata` из `.env`.
// В браузер отсюда ничего не попадает: ключ знает только сервер.

import { cityKey } from "../../prisma/cities-core";
import type { CompanyStatus, CompanySuggestion } from "@/lib/types";

/** Населённый пункт из подсказки DaData. */
export type DadataCity = {
  /** Код ФИАС города или посёлка — по нему город сохраняется в справочник один раз. */
  fiasId: string;
  /** «Шушары» — без типа («п», «г»). */
  name: string;
  /** «Ленинградская обл, Пушкинский р-н»; у Москвы, СПб, Севастополя — null. */
  region: string | null;
  lat: number | null;
  lon: number | null;
  /** «посёлок», «город» — только для показа в подсказке. */
  kind: string | null;
};

/** Адрес подсказок: к нему добавляется вид — /address, /party. */
export const DADATA_SUGGEST_URL = "https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest";
/** Защитный потолок запросов в сутки (бесплатно DaData даёт 10 000). */
export const DADATA_DAILY_LIMIT = 9000;
/** Сколько подсказок просить у DaData. */
const COUNT = 7;
/** Короче — не спрашиваем (экономия лимита). */
export const DADATA_MIN_CHARS = 3;
const MAX_QUERY = 100;
const MAX_FIELD = 100;
const CACHE_TTL_MS = 24 * 3600 * 1000;
const CACHE_MAX = 3000;
const PICKED_MAX = 5000;
const TIMEOUT_MS = 3000;
/** После отказа (неверный ключ, лимит DaData) — пауза, чтобы не долбить сервис. */
const PAUSE_MS = 10 * 60 * 1000;

const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * Населённые пункты из ответа `suggest/address` (границы city…settlement):
 * посёлок — если есть (`settlement`), иначе город. Регион — как в нашем
 * справочнике («Московская обл»), у посёлка добавляются район и город
 * («Ленинградская обл, Пушкинский р-н»). Без названия или кода ФИАС — пропуск.
 */
export function parseDadataCities(json: unknown): DadataCity[] {
  const list = (json as { suggestions?: unknown } | null)?.suggestions;
  if (!Array.isArray(list)) return [];
  const out: DadataCity[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    const d = (s as { data?: Record<string, unknown> } | null)?.data;
    if (!d || typeof d !== "object") continue;
    const settlement = str(d.settlement);
    const city = str(d.city);
    const name = settlement || city;
    const fiasId = str(settlement ? d.settlement_fias_id : d.city_fias_id) || str(d.fias_id);
    if (!name || !fiasId || name.length > MAX_FIELD || seen.has(fiasId)) continue;
    seen.add(fiasId);
    // Город федерального значения: регион «г Москва» = сам город — не пишем.
    const region = str(d.region_type) === "г" ? "" : str(d.region_with_type);
    const parts = [region, str(d.area_with_type), settlement && city ? str(d.city_with_type) : ""].filter(Boolean);
    out.push({
      fiasId,
      name,
      region: parts.join(", ").slice(0, MAX_FIELD) || null,
      lat: num(d.geo_lat),
      lon: num(d.geo_lon),
      kind: str(settlement ? d.settlement_type_full : d.city_type_full) || null,
    });
  }
  return out;
}

const STATUSES: CompanyStatus[] = ["ACTIVE", "LIQUIDATING", "LIQUIDATED", "BANKRUPT", "REORGANIZING"];

/**
 * Компании из ответа `suggest/party`: название — краткое с формой («ООО
 * "Ромашка"», «ИП Иванов Иван Иванович»), город юридического адреса,
 * руководитель с должностью, состояние. Без ИНН или названия — пропуск.
 */
export function parseDadataCompanies(json: unknown): CompanySuggestion[] {
  const list = (json as { suggestions?: unknown } | null)?.suggestions;
  if (!Array.isArray(list)) return [];
  const out: CompanySuggestion[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    const sug = s as { value?: unknown; data?: Record<string, unknown> } | null;
    const d = sug?.data;
    if (!d || typeof d !== "object") continue;
    const inn = str(d.inn);
    const names = (d.name ?? {}) as Record<string, unknown>;
    const name = (str(names.short_with_opf) || str(sug?.value) || str(names.full_with_opf)).slice(0, 200);
    if (!/^(\d{10}|\d{12})$/.test(inn) || !name || seen.has(inn)) continue;
    seen.add(inn);
    const address = (d.address ?? {}) as { value?: unknown; data?: Record<string, unknown> | null };
    const city = str(address.data?.city) || str(address.data?.settlement) || str(address.value).slice(0, 60);
    const mgmt = (d.management ?? {}) as Record<string, unknown>;
    const post = str(mgmt.post).toLowerCase();
    const director = str(mgmt.name) ? [str(mgmt.name), post].filter(Boolean).join(", ") : "";
    const status = str((d.state as Record<string, unknown> | undefined)?.status) as CompanyStatus;
    out.push({ inn, name, city: city || null, director: director.slice(0, 200) || null, status: STATUSES.includes(status) ? status : null });
  }
  return out;
}

/**
 * Ключ запроса компании (для кэша) или null — не спрашивать: цифры — только
 * полный ИНН (10 или 12), текст — от 3 букв. Кавычки и регистр не важны.
 */
export function companyQueryKey(query: string): string | null {
  const q = str(query).toLowerCase().replace(/ё/g, "е").replace(/[«»"'“”„`]/g, "").replace(/\s+/g, " ").trim();
  const digits = q.replace(/[\s-]/g, "");
  if (/^\d+$/.test(digits)) return digits.length === 10 || digits.length === 12 ? digits : null;
  return q.length >= DADATA_MIN_CHARS ? q.slice(0, MAX_QUERY) : null;
}

/** День по Москве (сутки DaData — у DaData, не время CRM) — для суточного потолка. */
const moscowDay = (now: number) => new Date(now + 3 * 3600 * 1000).toISOString().slice(0, 10);

export type DadataClientOptions = {
  apiKey: string;
  /** Адрес подсказок без вида (по умолчанию DADATA_SUGGEST_URL). */
  baseUrl?: string;
  dailyLimit?: number;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (msg: string) => void;
};

/**
 * Клиент подсказок: без ключа — пусто. Одинаковый ввод (по ключу запроса) берётся
 * из кэша на сутки и не тратит лимит. Запросов в сутки (МСК) — не больше
 * потолка; после отказа DaData (401/403/429) — пауза 10 минут. Ошибки сети и
 * таймаут (3 с) — пустой список: остаётся наш справочник.
 */
export function createDadataClient(opts: DadataClientOptions) {
  const apiKey = opts.apiKey.trim();
  const baseUrl = (opts.baseUrl || DADATA_SUGGEST_URL).replace(/\/+$/, "");
  const limit = opts.dailyLimit && opts.dailyLimit > 0 ? opts.dailyLimit : DADATA_DAILY_LIMIT;
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((m: string) => console.warn(m));

  const cache = new Map<string, { at: number; items: unknown[] }>();
  // Показанные подсказки — сохранить в справочник можно только их (данные
  // берутся отсюда, а не из браузера).
  const picked = new Map<string, DadataCity>();
  let day = "";
  let used = 0;
  let limitLogged = false;
  let pausedUntil = 0;

  function remember(items: DadataCity[]) {
    for (const c of items) {
      picked.delete(c.fiasId);
      picked.set(c.fiasId, c);
    }
    while (picked.size > PICKED_MAX) picked.delete(picked.keys().next().value as string);
    return items;
  }

  /** Запрос к DaData с кэшем, общим потолком и паузой; ошибки — пустой список. */
  async function call<T>(kind: "address" | "party", key: string, body: Record<string, unknown>, parse: (json: unknown) => T[]): Promise<T[]> {
    const cacheKey = `${kind}:${key}`;
    const t = now();
    const hit = cache.get(cacheKey);
    if (hit && t - hit.at < CACHE_TTL_MS) return hit.items as T[];
    if (t < pausedUntil) return [];
    const today = moscowDay(t);
    if (today !== day) {
      day = today;
      used = 0;
      limitLogged = false;
    }
    if (used >= limit) {
      if (!limitLogged) log(`DaData: на сегодня исчерпан защитный потолок (${limit} запросов) — до полуночи МСК без подсказок DaData`);
      limitLogged = true;
      return [];
    }
    used++;
    try {
      const res = await doFetch(`${baseUrl}/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Token ${apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (!res.ok) {
        if ([401, 403, 429].includes(res.status)) {
          pausedUntil = t + PAUSE_MS;
          log(`DaData: ответ ${res.status} (неверный ключ, не подтверждена почта или исчерпан лимит) — подсказки DaData выключены на 10 минут`);
        } else {
          log(`DaData: ответ ${res.status}`);
        }
        return [];
      }
      const items = parse(await res.json());
      cache.delete(cacheKey);
      cache.set(cacheKey, { at: t, items });
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
      return items;
    } catch (e) {
      log(`DaData недоступна: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }

  /** Города и посёлки (0.18.2): от 3 букв. */
  async function suggestCities(query: string): Promise<DadataCity[]> {
    const q = str(query).slice(0, MAX_QUERY);
    const key = cityKey(q);
    if (!apiKey || key.length < DADATA_MIN_CHARS) return [];
    const body = { query: q, count: COUNT, from_bound: { value: "city" }, to_bound: { value: "settlement" } };
    return remember(await call("address", key, body, parseDadataCities));
  }

  /** Компании (0.18.3): по полному ИНН или названию от 3 букв; только головные (без филиалов). */
  async function suggestCompanies(query: string): Promise<CompanySuggestion[]> {
    const key = companyQueryKey(query);
    if (!apiKey || !key) return [];
    const q = /^\d+$/.test(key) ? key : str(query).slice(0, MAX_QUERY);
    return call("party", key, { query: q, count: COUNT, branch_type: ["MAIN"] }, parseDadataCompanies);
  }

  return {
    enabled: !!apiKey,
    suggestCities,
    suggestCompanies,
    /** Показанная недавно подсказка по коду ФИАС (null — не показывали или забыта). */
    picked: (fiasId: string) => picked.get(fiasId) ?? null,
    /** Запросов к DaData за сегодня (МСК). */
    usedToday: () => (day === moscowDay(now()) ? used : 0),
  };
}

export type DadataClient = ReturnType<typeof createDadataClient>;
