"use client";

import { Draggable } from "@hello-pangea/dnd";
import { ClipboardList, Phone, Wallet } from "lucide-react";
import type { LeadDTO } from "@/lib/types";
import { formatMoney } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function LeadCard({
  lead,
  index,
  isAdmin,
  onOpen,
}: {
  lead: LeadDTO;
  index: number;
  isAdmin: boolean;
  onOpen: (lead: LeadDTO) => void;
}) {
  return (
    <Draggable draggableId={lead.id} index={index}>
      {(provided, snapshot) => (
        <Card
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => onOpen(lead)}
          className={`cursor-pointer p-3 transition-shadow hover:border-primary/50 ${
            snapshot.isDragging ? "shadow-lg ring-2 ring-primary" : ""
          }`}
        >
          <div className="mb-1 text-sm font-medium leading-snug">
            {lead.company}
          </div>
          {lead.contactName && (
            <div className="mb-2 text-xs text-muted-foreground">
              {lead.contactName}
            </div>
          )}

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Phone className="h-3 w-3 shrink-0" />
            <span className="truncate">{lead.phone}</span>
          </div>

          {lead.ordersCount > 0 && (
            <div
              className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
              title="Заявки по лиду"
            >
              <ClipboardList className="h-3 w-3" />
              Заявок: {lead.ordersCount}
            </div>
          )}

          {lead.dealAmount != null && (
            <div className="mt-1 flex items-center gap-1.5 text-xs font-medium">
              <Wallet className="h-3 w-3 shrink-0" />
              <span>{formatMoney(lead.dealAmount)} ₽</span>
            </div>
          )}

          {isAdmin && (
            <div className="mt-2 flex items-center gap-2 border-t pt-2">
              <Avatar className="h-5 w-5">
                <AvatarFallback className="text-[10px]">
                  {getInitials(lead.assignedManager.name)}
                </AvatarFallback>
              </Avatar>
              <span className="truncate text-xs text-muted-foreground">
                {lead.assignedManager.name}
              </span>
            </div>
          )}
        </Card>
      )}
    </Draggable>
  );
}
