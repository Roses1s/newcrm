import type { LeadStage } from "@/lib/types";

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
