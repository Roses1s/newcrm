import type {
  CommentDTO,
  LeadDTO,
  OrderDTO,
  OrderStatus,
  UserSummary,
} from "@/lib/types";

/** Общий include для загрузки лида со связями (доска, действия). */
export const LEAD_INCLUDE = {
  assignedManager: {
    select: { id: true, name: true, email: true, role: true, avatarUrl: true },
  },
  stage: { select: { id: true, name: true, color: true } },
  comments: {
    include: { author: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" as const },
  },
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
};

/** Форма ответа Prisma с включёнными assignedManager и comments. */
export type LeadWithRelations = {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  dealAmount: number | null;
  stage: { id: string; name: string; color: string } | null;
  position: number;
  priority?: number;
  route: string | null;
  cargoType: string | null;
  budget: string | null;
  nextCallDate?: Date | string | null;
  assignedManager: UserSummary;
  comments: {
    id: string;
    text: string;
    createdAt: Date | string;
    author: { id: string; name: string } | null;
    authorName?: string | null;
  }[];
  _count?: { orders: number };
  createdAt: Date | string;
  updatedAt: Date | string;
};

/** Автор, который мог быть удалён: показываем сохранённое имя с пометкой. */
export function authorOrDeleted(
  author: { id: string; name: string } | null,
  savedName: string | null | undefined,
): { id: string | null; name: string } {
  if (author) return author;
  return { id: null, name: `${savedName || "Сотрудник"} (удалён)` };
}

function iso(value: Date | string): string {
  return typeof value === "string" ? value : new Date(value).toISOString();
}

export function toLeadDTO(l: LeadWithRelations): LeadDTO {
  const comments: CommentDTO[] = l.comments.map((c) => ({
    id: c.id,
    text: c.text,
    createdAt: iso(c.createdAt),
    author: authorOrDeleted(c.author, c.authorName),
  }));

  return {
    id: l.id,
    company: l.company,
    contactName: l.contactName,
    phone: l.phone,
    dealAmount: l.dealAmount,
    // Этап есть всегда (prisma/migrate-stages.ts), заглушка — на всякий случай.
    stage: l.stage ?? { id: "", name: "Без этапа", color: "slate" },
    position: l.position,
    priority: l.priority ?? 0,
    route: l.route,
    cargoType: l.cargoType,
    budget: l.budget,
    nextCallDate: day(l.nextCallDate ?? null),
    assignedManager: l.assignedManager,
    comments,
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
    assignedManager: { id: string; name: string };
  };
  createdBy: { id: string; name: string } | null;
  createdByName?: string | null;
  loadingAddress: string;
  unloadingAddress: string;
  loadingDate: Date | string | null;
  unloadingDate: Date | string | null;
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
  createdAt: Date | string;
  updatedAt: Date | string;
};

/** Дата без времени (@db.Date хранится как полночь UTC) → "YYYY-MM-DD". */
function day(value: Date | string | null): string | null {
  if (!value) return null;
  return iso(value).slice(0, 10);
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
    loadingAddress: o.loadingAddress,
    unloadingAddress: o.unloadingAddress,
    loadingDate: day(o.loadingDate),
    unloadingDate: day(o.unloadingDate),
    cargo: o.cargo,
    weightTons: o.weightTons,
    volumeM3: o.volumeM3,
    vehicleType: o.vehicleType,
    clientRate: o.clientRate,
    carrierRate: o.carrierRate,
    carrierName: o.carrierName,
    driverName: o.driverName,
    driverPhone: o.driverPhone,
    vehiclePlate: o.vehiclePlate,
    comment: o.comment,
    createdAt: iso(o.createdAt),
    updatedAt: iso(o.updatedAt),
  };
}
