import type { OrderStatus } from "@/lib/types";

/** Цвет точки этапа по ключу (ключи — STAGE_COLOR_KEYS в prisma/stages-core.ts). */
/**
 * Цвета этапа по ключу (ключи — STAGE_COLOR_KEYS в prisma/stages-core.ts):
 * точка, полоса над колонкой и фон счётчика. Классы записаны целиком —
 * Tailwind находит их в этом файле (см. content в tailwind.config.ts).
 */
export const STAGE_COLORS: Record<string, { dot: string; bar: string; chip: string; label: string }> = {
  slate: { dot: "bg-slate-400", bar: "border-t-slate-400", chip: "bg-slate-400/25", label: "Серый" },
  amber: { dot: "bg-amber-400", bar: "border-t-amber-400", chip: "bg-amber-400/25", label: "Жёлтый" },
  blue: { dot: "bg-blue-400", bar: "border-t-blue-400", chip: "bg-blue-400/25", label: "Синий" },
  violet: { dot: "bg-violet-400", bar: "border-t-violet-400", chip: "bg-violet-400/25", label: "Фиолетовый" },
  rose: { dot: "bg-rose-400", bar: "border-t-rose-400", chip: "bg-rose-400/25", label: "Красный" },
  emerald: { dot: "bg-emerald-400", bar: "border-t-emerald-400", chip: "bg-emerald-400/25", label: "Зелёный" },
  sky: { dot: "bg-sky-400", bar: "border-t-sky-400", chip: "bg-sky-400/25", label: "Голубой" },
  orange: { dot: "bg-orange-400", bar: "border-t-orange-400", chip: "bg-orange-400/25", label: "Оранжевый" },
  teal: { dot: "bg-teal-400", bar: "border-t-teal-400", chip: "bg-teal-400/25", label: "Бирюзовый" },
  pink: { dot: "bg-pink-400", bar: "border-t-pink-400", chip: "bg-pink-400/25", label: "Розовый" },
};

export function stageDot(color: string | null | undefined): string {
  return STAGE_COLORS[color ?? ""]?.dot ?? STAGE_COLORS.slate.dot;
}

export function stageStyle(color: string | null | undefined) {
  return STAGE_COLORS[color ?? ""] ?? STAGE_COLORS.slate;
}

/** Максимальная длина названия этапа. */
export const MAX_STAGE_NAME = 40;

/** Максимальная длина полей лида (символов). */
export const LEAD_LIMITS = { company: 200, contactName: 120, phone: 50 } as const;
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
export const ORDER_STATUSES: OrderStatusMeta[] = [
  { value: "NEW", label: "Новая", badge: "bg-slate-500/15 text-slate-700 dark:text-slate-300", active: true },
  { value: "SEARCHING", label: "Поиск машины", badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300", active: true },
  { value: "ASSIGNED", label: "Машина назначена", badge: "bg-foreground text-background", active: true },
  { value: "IN_TRANSIT", label: "В пути", badge: "bg-violet-500/15 text-violet-700 dark:text-violet-300", active: true },
  { value: "DELIVERED", label: "Доставлена", badge: "bg-teal-500/15 text-teal-700 dark:text-teal-300", active: true },
  { value: "PAID", label: "Оплачена", badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", active: false },
  { value: "CANCELLED", label: "Отменена", badge: "bg-rose-500/15 text-rose-700 dark:text-rose-300", active: false },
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
