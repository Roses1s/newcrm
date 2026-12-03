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
  author: {
    id: string;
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
  assignedManager: UserSummary;
  comments: CommentDTO[];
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
  /** Только для Admin — переназначение менеджера. */
  assignedManagerId?: string;
}
