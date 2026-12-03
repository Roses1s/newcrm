"use client";

import { Draggable } from "@hello-pangea/dnd";
import { ClipboardList, Flame, Phone } from "lucide-react";
import type { LeadDTO } from "@/lib/types";
import { UserAvatar } from "@/components/user-avatar";
import { PriorityStars } from "@/components/priority-stars";
import { cn, formatDay, todayKey } from "@/lib/utils";

// Карточка лида на доске (оформление — как lead-card в макете).
// Плашка даты звонка: обычная — запланирован, жёлтая — сегодня, красная — просрочен.
function callState(day: string | null): { cls: string; title: string } {
  if (!day) return { cls: "border-border bg-surface-2 text-ink-3", title: "Звонок не запланирован" };
  const today = todayKey();
  const label = `Следующий звонок: ${formatDay(day)}`;
  if (day < today) return { cls: "border-transparent bg-destructive-soft text-destructive", title: `${label} (просрочен)` };
  if (day === today) return { cls: "border-transparent bg-warn-soft text-warn", title: `${label} (сегодня)` };
  return { cls: "border-border bg-surface-2 text-muted-foreground", title: label };
}

export function LeadCard({
  lead,
  index,
  onOpen,
  onPriority,
}: {
  lead: LeadDTO;
  index: number;
  onOpen: (lead: LeadDTO) => void;
  onPriority: (lead: LeadDTO, priority: number) => void;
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
            "flex cursor-pointer flex-col gap-[9px] rounded-[13px] border bg-card px-3.5 pb-3 pt-[13px] text-card-foreground shadow-xs transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-px hover:border-primary/25 hover:shadow-md",
            snapshot.isDragging && "border-primary/40 shadow-lg ring-2 ring-primary/30",
          )}
        >
          <div>
            <div className="flex items-start gap-1.5 text-[13.5px] font-[650] leading-[1.35] tracking-[-0.01em]">
              {lead.priority >= 3 && (
                <Flame className="mt-px h-3.5 w-3.5 shrink-0 text-orange-500" strokeWidth={2.2} aria-hidden />
              )}
              <span className="line-clamp-2 break-words">{lead.company}</span>
            </div>
            <div className="mt-0.5 truncate text-[11.5px] text-ink-3">
              {lead.contactName || "Контакт не указан"}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <span className="inline-flex h-[22px] max-w-full items-center truncate rounded-full bg-primary-soft px-2 text-[11px] font-semibold text-primary-ink">
              {lead.assignedManager.name}
            </span>
            {lead.ordersCount > 0 && (
              <span
                className="inline-flex h-[22px] items-center gap-1 rounded-full bg-money-soft px-2 text-[11px] font-semibold text-money"
                title="Заявки по лиду"
              >
                <ClipboardList className="h-3 w-3" />
                {lead.ordersCount}
              </span>
            )}
          </div>

          <PriorityStars value={lead.priority} onChange={(p) => onPriority(lead, p)} className="-ml-0.5 self-start" />

          <div className="flex items-center gap-1.5 border-t pt-[9px]">
            <Phone className="h-[13px] w-[13px] text-ink-3" strokeWidth={2} aria-hidden />
            <span
              title={call.title}
              aria-label={call.title}
              className={cn(
                "inline-flex h-6 items-center rounded-lg border px-2 font-mono text-[10.5px] tabular-nums",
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
}
