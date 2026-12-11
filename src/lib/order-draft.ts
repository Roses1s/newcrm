// Черновик формы «Новая заявка» (0.15.6).
// Всё введённое в форму сразу сохраняется в браузере (localStorage), чтобы
// обновление страницы, закрытие вкладки или «Отмена» ничего не стирали.
// Черновик живёт 5 минут с последнего изменения, удаляется после создания
// заявки и по кнопке «Очистить форму». У каждого пользователя — свои
// черновики; из лида — отдельный черновик на каждого клиента, в разделе
// «Заявки» — общий (вместе с выбранным клиентом).
// Модуль без React и без обращения к window: хранилище передаётся явно.

/** Срок жизни черновика с последнего изменения. */
export const ORDER_DRAFT_TTL_MS = 5 * 60 * 1000;

const PREFIX = "detroid:order-draft:";

/** Точка в форме; `cityId` — город, выбранный из подсказок справочника (0.18.0), "" — нет. */
export type StopDraft = { city: string; cityId: string; street: string; contact: string };

/** Поля формы новой заявки — ровно то, что видно в форме. */
export interface OrderDraftFields {
  leadId: string;
  number: string;
  createdAt: string;
  /** Время «Даты заявки» «ЧЧ:ММ» (0.19.14); "" — текущее. */
  createdTime: string;
  loading: StopDraft;
  unloading: StopDraft;
  loadingDate: string;
  unloadingDate: string;
  carrierName: string;
  carrierInn: string;
  carrierContact: string;
  carrierEmail: string;
}

export interface OrderDraft {
  fields: OrderDraftFields;
  /** Время последнего сохранения, мс. */
  savedAt: number;
}

/** Минимум от localStorage, который нужен черновику. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export const EMPTY_STOP: StopDraft = { city: "", cityId: "", street: "", contact: "" };

/** Пустая форма: дата заявки — `today`, клиент — `leadId` (из лида) или не выбран. */
export function emptyOrderDraft(today: string, leadId = ""): OrderDraftFields {
  return {
    leadId,
    number: "",
    createdAt: today,
    createdTime: "",
    loading: { ...EMPTY_STOP },
    unloading: { ...EMPTY_STOP },
    loadingDate: "",
    unloadingDate: "",
    carrierName: "",
    carrierInn: "",
    carrierContact: "",
    carrierEmail: "",
  };
}

/** Ключ черновика: пользователь + клиент (из лида) или «orders» (раздел «Заявки»). */
export function orderDraftKey(userId: string, leadId?: string): string {
  return `${PREFIX}${userId}:${leadId ? `lead:${leadId}` : "orders"}`;
}

/** Форма не отличается от пустой (черновик хранить незачем). */
export function isEmptyOrderDraft(fields: OrderDraftFields, empty: OrderDraftFields): boolean {
  return JSON.stringify(fields) === JSON.stringify(empty);
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const stop = (v: unknown): StopDraft => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { city: str(o.city), cityId: str(o.cityId), street: str(o.street), contact: str(o.contact) };
};

/** Разбор сохранённого текста; повреждённый или чужой формат — null. */
function parseDraft(raw: string | null): OrderDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as { savedAt?: unknown; fields?: Record<string, unknown> };
    if (typeof d?.savedAt !== "number" || !d.fields || typeof d.fields !== "object") return null;
    const f = d.fields;
    return {
      savedAt: d.savedAt,
      fields: {
        leadId: str(f.leadId),
        number: str(f.number),
        createdAt: str(f.createdAt),
        createdTime: str(f.createdTime),
        loading: stop(f.loading),
        unloading: stop(f.unloading),
        loadingDate: str(f.loadingDate),
        unloadingDate: str(f.unloadingDate),
        carrierName: str(f.carrierName),
        carrierInn: str(f.carrierInn),
        carrierContact: str(f.carrierContact),
        carrierEmail: str(f.carrierEmail),
      },
    };
  } catch {
    return null;
  }
}

const expired = (d: OrderDraft, now: number) => now - d.savedAt > ORDER_DRAFT_TTL_MS || d.savedAt > now + 60_000;

/** Черновик, если он есть и ему не больше 5 минут; просроченный удаляется. */
export function loadOrderDraft(storage: DraftStorage, key: string, now: number): OrderDraft | null {
  try {
    const d = parseDraft(storage.getItem(key));
    if (d && !expired(d, now)) return d;
    storage.removeItem(key);
  } catch {
    // localStorage недоступен (приватный режим и т. п.) — работаем без черновика.
  }
  return null;
}

/** Сохраняет черновик (время — `now`). Ошибки хранилища не мешают работе формы. */
export function saveOrderDraft(storage: DraftStorage, key: string, fields: OrderDraftFields, now: number): void {
  try {
    storage.setItem(key, JSON.stringify({ savedAt: now, fields } satisfies OrderDraft));
  } catch {
    // Переполнено или запрещено — без черновика.
  }
}

export function clearOrderDraft(storage: DraftStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // ничего
  }
}

/** Удаляет все просроченные черновики (и чужих лидов, и других пользователей). */
export function purgeOrderDrafts(storage: DraftStorage, now: number): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      const d = parseDraft(storage.getItem(k));
      if (!d || expired(d, now)) storage.removeItem(k);
    }
  } catch {
    // ничего
  }
}

/** Браузерное хранилище или null (на сервере и при запрете). */
export function browserDraftStorage(): DraftStorage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}
