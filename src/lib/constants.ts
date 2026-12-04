import type { OrderStatus } from "@/lib/types";

/**
 * Цвета этапа по ключу (ключи — STAGE_COLOR_KEYS в prisma/stages-core.ts).
 * Класс `dot` красит точку этапа, полоску под заголовком колонки и точки
 * в полосе этапов на странице лида. Классы записаны целиком — Tailwind
 * находит их в этом файле (см. content в tailwind.config.ts).
 */
export const STAGE_COLORS: Record<string, { dot: string; label: string }> = {
  slate: { dot: "bg-slate-400", label: "Серый" },
  amber: { dot: "bg-amber-400", label: "Жёлтый" },
  blue: { dot: "bg-blue-400", label: "Синий" },
  violet: { dot: "bg-violet-400", label: "Фиолетовый" },
  rose: { dot: "bg-rose-400", label: "Красный" },
  emerald: { dot: "bg-emerald-400", label: "Зелёный" },
  sky: { dot: "bg-sky-400", label: "Голубой" },
  orange: { dot: "bg-orange-400", label: "Оранжевый" },
  teal: { dot: "bg-teal-400", label: "Бирюзовый" },
  pink: { dot: "bg-pink-400", label: "Розовый" },
};

/** HEX цвета для пилюль тегов (те же ключи, что у этапов). */
export const TAG_HEX: Record<string, string> = {
  slate: "#64748b",
  amber: "#f59e0b",
  blue: "#3b82f6",
  violet: "#8b5cf6",
  rose: "#f43f5e",
  emerald: "#10b981",
  sky: "#0ea5e9",
  orange: "#f97316",
  teal: "#14b8a6",
  pink: "#ec4899",
};

export function tagHex(color: string | null | undefined): string {
  return TAG_HEX[color ?? ""] ?? TAG_HEX.slate;
}

/** Максимальная длина названия тега и число тегов у менеджера. */
export const MAX_TAG_NAME = 30;
export const MAX_TAGS_PER_OWNER = 50;

export function stageDot(color: string | null | undefined): string {
  return STAGE_COLORS[color ?? ""]?.dot ?? STAGE_COLORS.slate.dot;
}

/** Максимальная длина названия этапа. */
export const MAX_STAGE_NAME = 40;

/** Максимальная длина полей лида (символов). */
export const LEAD_LIMITS = { company: 200, contactName: 120, phone: 50, inn: 12, email: 120, accountant: 120 } as const;

/** Операторы ЭДО (поле «Оператор ЭДО» в карточке лида). */
export const EDO_OPERATORS: { value: string; label: string }[] = [
  { value: "kontur", label: "Контур.Диадок" },
  { value: "sbis", label: "СБИС / Saby" },
  { value: "astral", label: "Калуга Астрал" },
  { value: "taxcom", label: "Такском" },
  { value: "sberkorus", label: "СберКорус" },
];

export function edoLabel(value: string | null | undefined): string | null {
  return EDO_OPERATORS.find((o) => o.value === value)?.label ?? null;
}
/** Максимальный приоритет (звёзд). */
export const MAX_PRIORITY = 3;

export function priorityStars(p: number): string {
  const n = Math.max(0, Math.min(MAX_PRIORITY, Math.round(p)));
  return "★".repeat(n) + "☆".repeat(MAX_PRIORITY - n);
}

export const ROLE_LABELS: Record<"ADMIN" | "MANAGER", string> = {
  ADMIN: "Администратор",
  MANAGER: "Менеджер",
};

export interface OrderStatusMeta {
  value: OrderStatus;
  label: string;
  /** Классы бейджа статуса (фон + текст, светлая и тёмная тема). */
  badge: string;
  /** Заявка ещё в работе (не завершена и не отменена). */
  active: boolean;
}

/** Статусы заявки по порядку жизненного цикла. */
// Пастельные статусы макета: новый — warn, в работе — info/акцент, готово — money, отмена — danger.
export const ORDER_STATUSES: OrderStatusMeta[] = [
  { value: "NEW", label: "Новая", badge: "bg-secondary text-muted-foreground", active: true },
  { value: "SEARCHING", label: "Поиск машины", badge: "bg-warn-soft text-warn", active: true },
  { value: "ASSIGNED", label: "Машина назначена", badge: "bg-info-soft text-info", active: true },
  { value: "IN_TRANSIT", label: "В пути", badge: "bg-primary-soft text-primary-ink", active: true },
  { value: "DELIVERED", label: "Доставлена", badge: "bg-teal-500/15 text-teal-700 dark:text-teal-300", active: true },
  { value: "PAID", label: "Оплачена", badge: "bg-money-soft text-money", active: false },
  { value: "CANCELLED", label: "Отменена", badge: "bg-destructive-soft text-destructive", active: false },
];

const ORDER_STATUS_MAP = Object.fromEntries(
  ORDER_STATUSES.map((s) => [s.value, s]),
) as Record<OrderStatus, OrderStatusMeta>;

export function getOrderStatusMeta(status: OrderStatus): OrderStatusMeta {
  return ORDER_STATUS_MAP[status] ?? ORDER_STATUSES[0];
}

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && value in ORDER_STATUS_MAP;
}

/** Типы транспорта — подсказки в форме заявки (можно ввести свой). */
export const VEHICLE_TYPES = [
  "Тент 20 т",
  "Рефрижератор",
  "Изотерм",
  "Борт",
  "Контейнеровоз",
  "Трал",
  "Газель 1,5 т",
  "5 т",
  "10 т",
];

/** Cookie со свёрнутым боковым меню (читается на сервере — без «мигания»). */
export const SIDEBAR_COOKIE = "sidebar_collapsed";

/** Максимальный размер одного файла в чаттере (10 МБ; nginx пропускает до 10m). */
export const MAX_UPLOAD_BYTES = 10_000_000;
/** Сколько файлов можно прикрепить к одной записи чаттера. */
export const MAX_ATTACHMENTS_PER_NOTE = 10;
