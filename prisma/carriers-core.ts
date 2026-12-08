// Справочник перевозчиков (0.17.2) — чистые функции без базы. Используются и
// приложением (src/lib/carriers-data.ts, src/actions/carriers.ts), и
// prisma/prepare-db.ts (первичное заполнение справочника из заявок).

/** Данные перевозчика в заявке (её собственная копия). */
export type OrderCarrierFields = {
  carrierName: string | null;
  carrierInn: string | null;
  carrierContact: string | null;
  carrierEmail: string | null;
  createdAt: Date | string;
};

/** Запись справочника без id и дат. */
export type CarrierDraft = {
  name: string;
  nameKey: string;
  inn: string | null;
  contact: string | null;
  email: string | null;
};

/**
 * Название для сравнения: нижний регистр, «ё» → «е», без кавычек и лишних
 * пробелов. «ООО «Магистраль»» и «ооо  "магистраль"» — один перевозчик.
 */
export function carrierNameKey(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[«»"'“”„`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** ИНН без пробелов, если это 10 или 12 цифр; иначе null. */
export function validInn(inn: string | null | undefined): string | null {
  const v = (inn ?? "").replace(/\s/g, "");
  return /^(\d{10}|\d{12})$/.test(v) ? v : null;
}

/** Обрезанная строка с одиночными пробелами; пустая — null. */
export function cleanText(v: string | null | undefined): string | null {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t ? t : null;
}

/**
 * Перевозчики из заявок (первичное заполнение справочника): объединение по
 * ИНН, заявки без ИНН — по названию. Заявка без ИНН присоединяется к
 * перевозчику с ИНН, если он с таким названием ровно один. Каждое поле — из
 * самой свежей заявки, где оно заполнено. Без названия запись не создаётся.
 */
export function mergeCarriersFromOrders(orders: OrderCarrierFields[]): CarrierDraft[] {
  type Group = { name: string | null; inn: string | null; contact: string | null; email: string | null; keys: Set<string> };
  const byInn = new Map<string, Group>();
  const byName = new Map<string, Group>();
  const fill = (g: Group, o: OrderCarrierFields) => {
    g.name ??= cleanText(o.carrierName);
    g.contact ??= cleanText(o.carrierContact);
    g.email ??= cleanText(o.carrierEmail)?.toLowerCase() ?? null;
    const key = carrierNameKey(o.carrierName);
    if (key) g.keys.add(key);
  };
  const latestFirst = [...orders].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  for (const o of latestFirst) {
    const inn = validInn(o.carrierInn);
    const key = carrierNameKey(o.carrierName);
    if (!inn && !key) continue;
    const map = inn ? byInn : byName;
    const id = inn ?? key;
    let g = map.get(id);
    if (!g) {
      g = { name: null, inn, contact: null, email: null, keys: new Set() };
      map.set(id, g);
    }
    fill(g, o);
  }
  const result: Group[] = [...byInn.values()];
  for (const [key, g] of byName) {
    const twins = [...byInn.values()].filter((x) => x.keys.has(key));
    if (twins.length === 1) {
      twins[0].contact ??= g.contact;
      twins[0].email ??= g.email;
    } else {
      result.push(g);
    }
  }
  return result
    .filter((g): g is Group & { name: string } => !!g.name)
    .map((g) => ({ name: g.name, nameKey: carrierNameKey(g.name), inn: g.inn, contact: g.contact, email: g.email }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

/**
 * Какому перевозчику справочника принадлежит заявка (для «Заявок» и
 * «Последней заявки»): по ИНН; без ИНН — перевозчику без ИНН с тем же
 * названием, а если такого нет — единственному перевозчику с ИНН и этим
 * названием. Возвращает функцию «заявка → id перевозчика | null».
 */
export function carrierMatcher(
  carriers: { id: string; nameKey: string; inn: string | null }[],
): (o: { carrierName: string | null; carrierInn: string | null }) => string | null {
  const byInn = new Map<string, string>();
  const noInn = new Map<string, string>();
  const withInn = new Map<string, string[]>();
  for (const c of carriers) {
    if (c.inn) {
      byInn.set(c.inn, c.id);
      withInn.set(c.nameKey, [...(withInn.get(c.nameKey) ?? []), c.id]);
    } else if (!noInn.has(c.nameKey)) {
      noInn.set(c.nameKey, c.id);
    }
  }
  return (o) => {
    const inn = validInn(o.carrierInn);
    if (inn) return byInn.get(inn) ?? null;
    const key = carrierNameKey(o.carrierName);
    if (!key) return null;
    const own = noInn.get(key);
    if (own) return own;
    const list = withInn.get(key);
    return list && list.length === 1 ? list[0] : null;
  };
}
