"use client";

import { memo } from "react";
import { Draggable } from "@hello-pangea/dnd";
import { ClipboardList, Flame, Phone } from "lucide-react";
import type { BoardLeadDTO } from "@/lib/types";
import { UserAvatar } from "@/components/user-avatar";
import { PriorityStars } from "@/components/priority-stars";
import { TagChip } from "@/components/tag-chip";
import { cn, formatDay, todayKey } from "@/lib/utils";

// Карточка лида на доске (оформление — как lead-card в макете).
// Аватар компании на карточке не показывается (0.14.5) — он есть на странице
// лида и в «Клиентах».
// Плашка даты звонка: обычная — запланирован, жёлтая — сегодня, красная — просрочен.
function callState(day: string | null): { cls: string; title: string } {
  if (!day) return { cls: "border-border bg-surface-2 text-ink-3", title: "Звонок не запланирован" };
  const today = todayKey();
  const label = `Следующий звонок: ${formatDay(day)}`;
  if (day < today) return { cls: "border-transparent bg-destructive-soft text-destructive", title: `${label} (просрочен)` };
  if (day === today) return { cls: "border-transparent bg-warn-soft text-warn", title: `${label} (сегодня)` };
  return { cls: "border-border bg-surface-2 text-muted-foreground", title: label };
}

// memo (0.19.11): на доске сотни карточек; при перетаскивании, поиске или смене
// приоритета перерисовываются только изменившиеся. Обработчики приходят с доски
// постоянными (useCallback в kanban-board.tsx), лид не изменился — тот же объект.
export const LeadCard = memo(function LeadCard({
  lead,
  index,
  onOpen,
  onPriority,
}: {
  lead: BoardLeadDTO;
  index: number;
  onOpen: (lead: BoardLeadDTO) => void;
  onPriority: (lead: BoardLeadDTO, priority: number) => void;
}) {
  const call = callState(lead.nextCallDate);

  return (
    <Draggable draggableId={lead.id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => onOpen(lead)}
          data-lead-card={lead.id}
          className={cn(
            "flex cursor-pointer flex-col gap-[0.5625rem] rounded-[0.8125rem] border bg-card px-3.5 pb-3 pt-[0.8125rem] text-card-foreground shadow-xs transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-px hover:border-primary/25 hover:shadow-md",
            snapshot.isDragging && "border-primary/40 shadow-lg ring-2 ring-primary/30",
          )}
        >
          <div>
            <div className="flex items-start gap-1.5 text-[0.84375rem] font-[650] leading-[1.35] tracking-[-0.01em]">
              {lead.priority >= 3 && (
                <Flame className="mt-px h-3.5 w-3.5 shrink-0 text-orange-500" strokeWidth={2.2} aria-hidden />
              )}
              <span className="line-clamp-2 break-words">{lead.company}</span>
            </div>
            <div className="mt-0.5 truncate text-[0.71875rem] text-ink-3">
              {lead.contactName || "Контакт не указан"}
            </div>
          </div>

          {(lead.tags.length > 0 || lead.ordersCount > 0) && (
          <div className="flex flex-wrap items-center gap-1" data-card-tags>
            {lead.tags.map((t) => (
              <TagChip key={t.id} tag={t} size="md" />
            ))}
            {lead.ordersCount > 0 && (
              <span
                className="inline-flex h-[1.375rem] items-center gap-1 rounded-full bg-money-soft px-2 text-[0.6875rem] font-semibold text-money"
                title="Заявки по лиду"
              >
                <ClipboardList className="h-3 w-3" />
                {lead.ordersCount}
              </span>
            )}
          </div>
          )}

          <PriorityStars value={lead.priority} onChange={(p) => onPriority(lead, p)} className="-ml-0.5 self-start" />

          <div className="flex items-center gap-1.5 border-t pt-[0.5625rem]">
            <Phone className="h-[0.8125rem] w-[0.8125rem] text-ink-3" strokeWidth={2} aria-hidden />
            <span
              title={call.title}
              aria-label={call.title}
              className={cn(
                "inline-flex h-6 items-center rounded-lg border px-2 font-mono text-[0.65625rem] tabular-nums",
                call.cls,
              )}
            >
              {lead.nextCallDate ? formatDay(lead.nextCallDate).slice(0, 5) : "—"}
            </span>
            <UserAvatar
              name={lead.assignedManager.name}
              src={lead.assignedManager.avatarUrl}
              size="sm"
              className="ml-auto"
              title={lead.assignedManager.name}
            />
          </div>
        </div>
      )}
    </Draggable>
  );
});
