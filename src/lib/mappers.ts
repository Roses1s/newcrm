import type {
  CommentDTO,
  LeadDTO,
  LeadStage,
  UserSummary,
} from "@/lib/types";

/** Форма ответа Prisma с включёнными assignedManager и comments. */
export type LeadWithRelations = {
  id: string;
  company: string;
  contactName: string | null;
  phone: string;
  dealAmount: number | null;
  stage: string;
  position: number;
  route: string | null;
  cargoType: string | null;
  budget: string | null;
  assignedManager: UserSummary;
  comments: {
    id: string;
    text: string;
    createdAt: Date | string;
    author: { id: string; name: string };
  }[];
  createdAt: Date | string;
  updatedAt: Date | string;
};

function iso(value: Date | string): string {
  return typeof value === "string" ? value : new Date(value).toISOString();
}

export function toLeadDTO(l: LeadWithRelations): LeadDTO {
  const comments: CommentDTO[] = l.comments.map((c) => ({
    id: c.id,
    text: c.text,
    createdAt: iso(c.createdAt),
    author: c.author,
  }));

  return {
    id: l.id,
    company: l.company,
    contactName: l.contactName,
    phone: l.phone,
    dealAmount: l.dealAmount,
    stage: l.stage as LeadStage,
    position: l.position,
    route: l.route,
    cargoType: l.cargoType,
    budget: l.budget,
    assignedManager: l.assignedManager,
    comments,
    createdAt: iso(l.createdAt),
    updatedAt: iso(l.updatedAt),
  };
}
