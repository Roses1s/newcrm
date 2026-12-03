import type { LeadStage, OrderStatus } from "@/lib/types";

export interface StageMeta {
  value: LeadStage;
  label: string;
  /** Цвет точки/акцента колонки (tailwind-класс фона). */
  dot: string;
}

/** Порядок колонок канбан-доски (совпадает с порядком в Prisma-схеме). */
export const STAGES: StageMeta[] = [
  { value: "NEW", label: "Новый", dot: "bg-slate-400" },
  { value: "CALLBACK", label: "Перезвонить", dot: "bg-amber-400" },
  { value: "LPR", label: "Вышел на ЛПР", dot: "bg-blue-400" },
  { value: "POTENTIAL", label: "Потенциальный", dot: "bg-violet-400" },
  { value: "LEFT", label: "Уехали", dot: "bg-rose-400" },
  { value: "WAITING", label: "Ждем заявку", dot: "bg-emerald-400" },
];

const STAGE_MAP: Record<LeadStage, StageMeta> = STAGES.reduce(
  (acc, s) => {
    acc[s.value] = s;
    return acc;
  },
  {} as Record<LeadStage, StageMeta>,
);

export function getStageMeta(stage: LeadStage): StageMeta {
  return STAGE_MAP[stage];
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
  { value: "ASSIGNED", label: "Машина назначена", badge: "bg-blue-500/15 text-blue-700 dark:text-blue-300", active: true },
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
