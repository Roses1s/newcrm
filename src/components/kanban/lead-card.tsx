"use client";

import { Draggable } from "@hello-pangea/dnd";
import { ClipboardList, Clock } from "lucide-react";
import type { LeadDTO } from "@/lib/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { PriorityStars } from "@/components/priority-stars";
import { APP_TIME_ZONE, cn, formatDay } from "@/lib/utils";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Сегодня «YYYY-MM-DD» по времени CRM (одинаково на сервере и в браузере). */
function todayKey(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });
}

function callState(day: string | null): { cls: string; title: string } {
  if (!day) return { cls: "text-muted-foreground/60", title: "Звонок не запланирован" };
  const today = todayKey();
  const label = `Следующий звонок: ${formatDay(day)}`;
  if (day < today) return { cls: "text-rose-500", title: `${label} (просрочен)` };
  if (day === today) return { cls: "text-amber-500", title: `${label} (сегодня)` };
  return { cls: "text-emerald-600 dark:text-emerald-400", title: label };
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
        <Card
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => onOpen(lead)}
          data-lead-card={lead.id}
          className={`cursor-pointer p-3 shadow-sm transition-all hover:border-primary/60 hover:shadow-md ${
            snapshot.isDragging ? "shadow-lg ring-2 ring-primary" : ""
          }`}
        >
          <div className="text-sm font-semibold leading-snug">{lead.company}</div>
          {lead.contactName && (
            <div className="mt-0.5 text-xs text-muted-foreground">{lead.contactName}</div>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <span className="max-w-full truncate rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-foreground/80">
              {lead.assignedManager.name}
            </span>
            {lead.ordersCount > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                title="Заявки по лиду"
              >
                <ClipboardList className="h-3 w-3" />
                {lead.ordersCount}
              </span>
            )}
          </div>

          <div className="mt-2 flex items-center gap-2">
            <PriorityStars value={lead.priority} onChange={(p) => onPriority(lead, p)} />
            <span title={call.title} aria-label={call.title} className="inline-flex items-center gap-1">
              <Clock className={cn("h-4 w-4", call.cls)} />
              {lead.nextCallDate && (
                <span className={cn("text-[11px]", call.cls)}>{formatDay(lead.nextCallDate).slice(0, 5)}</span>
              )}
            </span>
            <Avatar className="ml-auto h-6 w-6" title={lead.assignedManager.name}>
              {lead.assignedManager.avatarUrl && (
                <AvatarImage src={lead.assignedManager.avatarUrl} alt={lead.assignedManager.name} />
              )}
              <AvatarFallback className="text-[10px]">
                {getInitials(lead.assignedManager.name)}
              </AvatarFallback>
            </Avatar>
          </div>
        </Card>
      )}
    </Draggable>
  );
}
