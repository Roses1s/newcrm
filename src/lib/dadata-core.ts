// Подсказки городов DaData (0.18.2): разбор ответа и клиент с кэшем, суточным
// потолком и паузой после отказа. Без `server-only` и без чтения окружения —
// для unit-тестов; на сервере клиент создаётся в `@/lib/dadata` из `.env`.
// В браузер отсюда ничего не попадает: ключ знает только сервер.

import { cityKey } from "../../prisma/cities-core";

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

export const DADATA_SUGGEST_URL = "https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest/address";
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

/** День по Москве (сутки DaData) — для суточного потолка. */
const moscowDay = (now: number) => new Date(now + 3 * 3600 * 1000).toISOString().slice(0, 10);

export type DadataClientOptions = {
  apiKey: string;
  url?: string;
  dailyLimit?: number;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (msg: string) => void;
};

/**
 * Клиент подсказок: без ключа — пусто. Одинаковый ввод (по cityKey) берётся
 * из кэша на сутки и не тратит лимит. Запросов в сутки (МСК) — не больше
 * потолка; после отказа DaData (401/403/429) — пауза 10 минут. Ошибки сети и
 * таймаут (3 с) — пустой список: остаётся наш справочник.
 */
export function createDadataClient(opts: DadataClientOptions) {
  const apiKey = opts.apiKey.trim();
  const url = opts.url || DADATA_SUGGEST_URL;
  const limit = opts.dailyLimit && opts.dailyLimit > 0 ? opts.dailyLimit : DADATA_DAILY_LIMIT;
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((m: string) => console.warn(m));

  const cache = new Map<string, { at: number; items: DadataCity[] }>();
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

  async function suggest(query: string): Promise<DadataCity[]> {
    const q = str(query).slice(0, MAX_QUERY);
    const key = cityKey(q);
    if (!apiKey || key.length < DADATA_MIN_CHARS) return [];
    const t = now();
    const hit = cache.get(key);
    if (hit && t - hit.at < CACHE_TTL_MS) return remember(hit.items);
    if (t < pausedUntil) return [];
    const today = moscowDay(t);
    if (today !== day) {
      day = today;
      used = 0;
      limitLogged = false;
    }
    if (used >= limit) {
      if (!limitLogged) log(`DaData: на сегодня исчерпан защитный потолок (${limit} запросов) — до полуночи МСК только свой справочник`);
      limitLogged = true;
      return [];
    }
    used++;
    try {
      const res = await doFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Token ${apiKey}` },
        body: JSON.stringify({ query: q, count: COUNT, from_bound: { value: "city" }, to_bound: { value: "settlement" } }),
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
      const items = parseDadataCities(await res.json());
      cache.delete(key);
      cache.set(key, { at: t, items });
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
      return remember(items);
    } catch (e) {
      log(`DaData недоступна: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }

  return {
    enabled: !!apiKey,
    suggest,
    /** Показанная недавно подсказка по коду ФИАС (null — не показывали или забыта). */
    picked: (fiasId: string) => picked.get(fiasId) ?? null,
    /** Запросов к DaData за сегодня (МСК). */
    usedToday: () => (day === moscowDay(now()) ? used : 0),
  };
}

export type DadataClient = ReturnType<typeof createDadataClient>;
