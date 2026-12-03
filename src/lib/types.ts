// Доменные типы приложения.
// Используются слоем UI и прослойкой данных, чтобы код type-check'ился
// независимо от сгенерированных типов Prisma (актуально при локальной сборке
// без загруженного движка Prisma).

export type Role = "ADMIN" | "MANAGER";

export type LeadStage =
  | "NEW"
  | "CALLBACK"
  | "LPR"
  | "POTENTIAL"
  | "LEFT"
  | "WAITING";

export type OrderStatus =
  | "NEW"
  | "SEARCHING"
  | "ASSIGNED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "PAID"
  | "CANCELLED";

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarUrl: string | null;
}

export interface CommentDTO {
  id: string;
  text: string;
  createdAt: string; // ISO
  /** id = null — автор удалён (name = «Имя (удалён)»). */
  author: {
    id: string | null;
    name: string;
  };
}

export interface LeadDTO {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  dealAmount: number | null;
  stage: LeadStage;
  position: number;
  route: string | null;
  cargoType: string | null;
  budget: string | null;
  /** Дата следующего звонка «YYYY-MM-DD» или null. */
  nextCallDate: string | null;
  assignedManager: UserSummary;
  comments: CommentDTO[];
  /** Количество заявок по лиду. */
  ordersCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarUrl: string | null;
}

export interface CreateLeadInput {
  company: string;
  contactName?: string | null;
  phone: string;
  dealAmount?: number | null;
  stage: LeadStage;
  route?: string | null;
  cargoType?: string | null;
  budget?: string | null;
  /** Дата следующего звонка «YYYY-MM-DD» (пусто — не задана). */
  nextCallDate?: string | null;
  /** Только для Admin — кому назначить лида. */
  assignedManagerId?: string;
  /** Необязательный первый комментарий (Chatter). */
  comment?: string;
}

export interface UpdateLeadInput {
  id: string;
  company: string;
  contactName?: string | null;
  phone: string;
  dealAmount?: number | null;
  stage: LeadStage;
  route?: string | null;
  cargoType?: string | null;
  budget?: string | null;
  /** Дата следующего звонка «YYYY-MM-DD» (пусто — не задана). */
  nextCallDate?: string | null;
  /** Только для Admin — переназначение менеджера. */
  assignedManagerId?: string;
}

/** Менеджер в списках выбора (фильтр доски, форма лида). */
export interface ManagerOption {
  id: string;
  name: string;
  isActive: boolean;
}

/** Строка таблицы «Пользователи» (только для Admin). */
export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  leadsCount: number;
  createdAt: string; // ISO
}

/** Результат серверного действия. */
export type ActionResult = { ok: true } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Заявки и клиенты
// ---------------------------------------------------------------------------

/** Клиент заявки (лид, из которого она создана). */
export interface OrderClient {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
}

export interface OrderDTO {
  id: string;
  number: number;
  status: OrderStatus;
  client: OrderClient;
  manager: { id: string; name: string };
  /** id = null — автор удалён. */
  createdBy: { id: string | null; name: string };
  loadingAddress: string;
  unloadingAddress: string;
  /** Дата в формате YYYY-MM-DD */
  loadingDate: string | null;
  unloadingDate: string | null;
  cargo: string | null;
  weightTons: number | null;
  volumeM3: number | null;
  vehicleType: string | null;
  clientRate: number | null;
  carrierRate: number | null;
  carrierName: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehiclePlate: string | null;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Поля формы заявки (создание и редактирование). */
export interface OrderInput {
  status: OrderStatus;
  loadingAddress: string;
  unloadingAddress: string;
  loadingDate: string | null;
  unloadingDate: string | null;
  cargo: string | null;
  weightTons: number | null;
  volumeM3: number | null;
  vehicleType: string | null;
  clientRate: number | null;
  carrierRate: number | null;
  carrierName: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehiclePlate: string | null;
  comment: string | null;
}

/** Лид в списке выбора при создании заявки. */
export interface LeadOption {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  route: string | null;
  cargoType: string | null;
  managerName: string;
}

/**
 * Строка раздела «Клиенты» — все лиды CRM.
 * Для чужих клиентов (canOpen = false) сервер отдаёт только название, этап и
 * ответственного менеджера: контакты и финансы обнулены и в браузер не попадают.
 */
export interface ClientRow {
  id: string;
  company: string;
  stage: LeadStage;
  manager: { id: string; name: string };
  /** Свой клиент (или пользователь — Admin): можно открыть карточку. */
  canOpen: boolean;
  contactName: string | null;
  phone: string | null;
  ordersCount: number | null;
  activeOrdersCount: number | null;
  /** Сумма ставок клиента по неотменённым заявкам */
  turnover: number | null;
  /** Сумма маржи по неотменённым заявкам (где указаны обе ставки) */
  margin: number | null;
  lastOrderAt: string | null;
}

// ---------------------------------------------------------------------------
// Чаттер лида: записи, история изменений, файлы
// ---------------------------------------------------------------------------

export interface AttachmentDTO {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

/** Изменение поля: «старое → новое (Поле)». */
export interface FieldChange {
  field: string;
  from: string | null;
  to: string | null;
}

export interface FeedAuthor {
  /** null — автор удалён (name = «Имя (удалён)»). */
  id: string | null;
  name: string;
}

/** Запись чаттера: примечание (текст + файлы) или событие истории. */
export type FeedItem =
  | {
      kind: "note";
      id: string;
      createdAt: string;
      author: FeedAuthor;
      text: string;
      attachments: AttachmentDTO[];
    }
  | {
      kind: "event";
      id: string;
      createdAt: string;
      author: FeedAuthor;
      text: string | null;
      changes: FieldChange[];
    };
