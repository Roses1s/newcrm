import type { LeadDTO } from "@/lib/types";

export interface LeadFilters {
  /** Поиск по компании, контакту, телефону, маршруту, грузу, бюджету, менеджеру. */
  query: string;
  /** Сумма сделки «от» (строка из поля ввода, пусто — без ограничения). */
  amountFrom: string;
  /** Сумма сделки «до». */
  amountTo: string;
}

export const EMPTY_FILTERS: LeadFilters = { query: "", amountFrom: "", amountTo: "" };

/** Превращает ввод вида «250 000» / «1,5» в число; пусто или мусор — null. */
export function parseAmountInput(value: string): number | null {
  const clean = value.replace(/\s/g, "").replace(",", ".");
  if (clean === "") return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export function hasActiveFilters(f: LeadFilters): boolean {
  return (
    f.query.trim() !== "" ||
    parseAmountInput(f.amountFrom) !== null ||
    parseAmountInput(f.amountTo) !== null
  );
}

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Создаёт функцию-предикат для фильтрации лидов. */
export function createLeadMatcher(f: LeadFilters): (lead: LeadDTO) => boolean {
  const query = f.query.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const queryDigits = digits(query);
  const from = parseAmountInput(f.amountFrom);
  const to = parseAmountInput(f.amountTo);

  return (lead) => {
    if (from !== null || to !== null) {
      if (lead.dealAmount == null) return false;
      if (from !== null && lead.dealAmount < from) return false;
      if (to !== null && lead.dealAmount > to) return false;
    }

    if (words.length === 0) return true;

    // Телефон ищем по цифрам: «495 111» найдёт «+7 (495) 111-22-33».
    if (queryDigits.length >= 3 && digits(lead.phone).includes(queryDigits)) {
      return true;
    }

    const haystack = [
      lead.company,
      lead.contactName,
      lead.phone,
      lead.route,
      lead.cargoType,
      lead.budget,
      lead.assignedManager.name,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    // Все слова запроса должны встречаться (в любом порядке).
    return words.every((w) => haystack.includes(w));
  };
}

/**
 * Перенос карточки при включённых фильтрах: индексы Drag-and-Drop относятся к
 * отфильтрованным (видимым) спискам, а сохранять нужно полный порядок колонок.
 *
 * Возвращает новые полные списки исходной и целевой колонок.
 */
export function moveWithHidden(params: {
  fullSource: LeadDTO[];
  fullDest: LeadDTO[];
  sameColumn: boolean;
  visibleSource: LeadDTO[];
  visibleDest: LeadDTO[];
  sourceIndex: number;
  destIndex: number;
}): { source: LeadDTO[]; dest: LeadDTO[] } {
  const { fullSource, fullDest, sameColumn, visibleSource, visibleDest, sourceIndex, destIndex } =
    params;

  const moved = visibleSource[sourceIndex];
  if (!moved) {
    return { source: fullSource, dest: sameColumn ? fullSource : fullDest };
  }

  const source = fullSource.filter((l) => l.id !== moved.id);
  const dest = sameColumn ? source : [...fullDest];

  // Видимый список целевой колонки без перетаскиваемой карточки.
  const visibleTarget = visibleDest.filter((l) => l.id !== moved.id);
  const before = visibleTarget[destIndex];

  let insertAt: number;
  if (before) {
    // Ставим прямо перед карточкой, которая сейчас на этом месте в видимом списке.
    insertAt = dest.findIndex((l) => l.id === before.id);
  } else if (visibleTarget.length > 0) {
    // В конец видимого списка — сразу после последней видимой карточки.
    const last = visibleTarget[visibleTarget.length - 1];
    insertAt = dest.findIndex((l) => l.id === last.id) + 1;
  } else {
    insertAt = dest.length;
  }
  if (insertAt < 0) insertAt = dest.length;

  dest.splice(insertAt, 0, moved);
  return { source: sameColumn ? dest : source, dest };
}
