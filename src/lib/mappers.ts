import type {
  LeadDTO,
  OrderDTO,
  OrderStatus,
  OrderStopDTO,
  OrderStopKind,
  TagDTO,
  UserSummary,
  VatRate,
} from "@/lib/types";

/** Общий include для загрузки лида со связями (доска, действия). */
export const LEAD_INCLUDE = {
  assignedManager: {
    select: { id: true, name: true, email: true, role: true, avatarUrl: true },
  },
  stage: { select: { id: true, name: true, color: true } },
  tags: {
    select: { tag: { select: { id: true, name: true, color: true } } },
    orderBy: { createdAt: "asc" as const },
  },
  // Примечания чаттера сюда не входят: доска их не показывает, а страница
  // лида загружает ленту отдельно (src/lib/lead-feed.ts).
  _count: { select: { orders: true } },
};

/** Общий include для загрузки заявки со связями. */
export const ORDER_INCLUDE = {
  lead: {
    select: {
      id: true,
      company: true,
      contactName: true,
      phone: true,
      assignedManager: { select: { id: true, name: true } },
    },
  },
  createdBy: { select: { id: true, name: true } },
  // Точки маршрута (0.15.0): загрузка, затем выгрузка, по порядку.
  stops: {
    select: {
      id: true,
      kind: true,
      position: true,
      city: true,
      cityId: true,
      cityRef: { select: { region: true } },
      street: true,
      contact: true,
    },
    orderBy: [{ kind: "asc" as const }, { position: "asc" as const }, { id: "asc" as const }],
  },
};

/** Форма ответа Prisma с LEAD_INCLUDE. */
export type LeadWithRelations = {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  stage: { id: string; name: string; color: string } | null;
  position: number;
  priority?: number;
  nextCallDate?: Date | string | null;
  inn?: string | null;
  email?: string | null;
  edoOperator?: string | null;
  accountant?: string | null;
  logoKey?: string | null;
  assignedManager: UserSummary | null;
  refusalReason?: string | null;
  refusalComment?: string | null;
  refusedByName?: string | null;
  refusedAt?: Date | string | null;
  tags?: { tag: TagDTO }[];
  _count?: { orders: number };
  createdAt: Date | string;
  updatedAt: Date | string;
};

/** Адрес аватара компании; ключ файла в адресе — новый файл не берётся из кэша. */
export function leadLogoUrl(id: string, key: string | null | undefined): string | null {
  return key ? `/api/leads/${id}/logo?v=${key}` : null;
}

/** Автор, который мог быть удалён: показываем сохранённое имя с пометкой. */
export function authorOrDeleted(
  author: { id: string; name: string } | null,
  savedName: string | null | undefined,
): { id: string | null; name: string } {
  if (author) return author;
  return { id: null, name: `${savedName || "Сотрудник"} (удалён)` };
}

/** DECIMAL(12,2) из БД (Prisma.Decimal) → число рублей с копейками. */
export function moneyOrNull(value: { toString(): string } | number | null | undefined): number | null {
  if (value == null) return null;
  return typeof value === "number" ? value : Number(value.toString());
}

function iso(value: Date | string): string {
  return typeof value === "string" ? value : new Date(value).toISOString();
}

export function toLeadDTO(l: LeadWithRelations): LeadDTO {
  return {
    id: l.id,
    company: l.company,
    contactName: l.contactName,
    phone: l.phone,
    stage: l.stage,
    position: l.position,
    priority: l.priority ?? 0,
    nextCallDate: day(l.nextCallDate ?? null),
    inn: l.inn ?? null,
    email: l.email ?? null,
    edoOperator: l.edoOperator ?? null,
    accountant: l.accountant ?? null,
    logoUrl: leadLogoUrl(l.id, l.logoKey),
    assignedManager: l.assignedManager,
    refusal: l.refusedAt
      ? {
          reason: l.refusalReason ?? "—",
          comment: l.refusalComment ?? null,
          byName: l.refusedByName ?? null,
          at: iso(l.refusedAt),
        }
      : null,
    tags: (l.tags ?? []).map((t) => t.tag),
    ordersCount: l._count?.orders ?? 0,
    createdAt: iso(l.createdAt),
    updatedAt: iso(l.updatedAt),
  };
}

/** Форма ответа Prisma для заявки с ORDER_INCLUDE. */
export type OrderWithRelations = {
  id: string;
  number: number;
  status: string;
  lead: {
    id: string;
    company: string;
    contactName: string | null;
    phone: string;
    /** null — клиент в отказе (0.19.1). */
    assignedManager: { id: string; name: string } | null;
  };
  createdBy: { id: string; name: string } | null;
  createdByName?: string | null;
  stops: {
    id: string;
    kind: string;
    position: number;
    city: string | null;
    cityId: string | null;
    cityRef: { region: string | null } | null;
    street: string | null;
    contact: string | null;
  }[];
  loadingDate: Date | string | null;
  unloadingDate: Date | string | null;
  cargo: string | null;
  weightTons: number | null;
  volumeM3: number | null;
  vehicleType: string | null;
  /** DECIMAL из БД (Prisma.Decimal). */
  clientRate: { toString(): string } | number | null;
  carrierRate: { toString(): string } | number | null;
  clientVat: string;
  carrierVat: string;
  carrierName: string | null;
  carrierInn: string | null;
  carrierContact: string | null;
  carrierEmail: string | null;
  hasTrailer: boolean;
  trailerPlate: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehiclePlate: string | null;
  comment: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

/** Дата без времени (@db.Date хранится как полночь UTC) → "YYYY-MM-DD". */
function day(value: Date | string | null): string | null {
  if (!value) return null;
  return iso(value).slice(0, 10);
}

/** Точки маршрута одного вида по порядку. */
function stopsOf(o: OrderWithRelations, kind: OrderStopKind): OrderStopDTO[] {
  return o.stops
    .filter((s) => s.kind === kind)
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      kind,
      city: s.city,
      cityId: s.cityId,
      cityRegion: s.cityRef?.region ?? null,
      street: s.street,
      contact: s.contact,
    }));
}

export function toOrderDTO(o: OrderWithRelations): OrderDTO {
  const { lead } = o;
  return {
    id: o.id,
    number: o.number,
    status: o.status as OrderStatus,
    client: {
      id: lead.id,
      company: lead.company,
      contactName: lead.contactName,
      phone: lead.phone,
    },
    manager: lead.assignedManager,
    createdBy: authorOrDeleted(o.createdBy, o.createdByName),
    loadingStops: stopsOf(o, "LOADING"),
    unloadingStops: stopsOf(o, "UNLOADING"),
    loadingDate: day(o.loadingDate),
    unloadingDate: day(o.unloadingDate),
    cargo: o.cargo,
    weightTons: o.weightTons,
    volumeM3: o.volumeM3,
    vehicleType: o.vehicleType,
    clientRate: moneyOrNull(o.clientRate),
    carrierRate: moneyOrNull(o.carrierRate),
    clientVat: o.clientVat as VatRate,
    carrierVat: o.carrierVat as VatRate,
    carrierName: o.carrierName,
    carrierInn: o.carrierInn,
    carrierContact: o.carrierContact,
    carrierEmail: o.carrierEmail,
    hasTrailer: o.hasTrailer,
    trailerPlate: o.trailerPlate,
    driverName: o.driverName,
    driverPhone: o.driverPhone,
    vehiclePlate: o.vehiclePlate,
    comment: o.comment,
    createdAt: iso(o.createdAt),
    updatedAt: iso(o.updatedAt),
  };
}
