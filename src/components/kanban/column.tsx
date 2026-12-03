"use client";

import { Droppable } from "@hello-pangea/dnd";
import type { StageMeta } from "@/lib/constants";
import type { LeadDTO } from "@/lib/types";
import { LeadCard } from "./lead-card";

export function Column({
  stage,
  leads,
  isAdmin,
  onOpen,
}: {
  stage: StageMeta;
  leads: LeadDTO[];
  isAdmin: boolean;
  onOpen: (lead: LeadDTO) => void;
}) {
  return (
    <div className="flex w-72 shrink-0 flex-col rounded-lg bg-muted/50">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${stage.dot}`} />
          <span className="text-sm font-semibold">{stage.label}</span>
        </div>
        <span className="rounded-full bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {leads.length}
        </span>
      </div>

      <Droppable droppableId={stage.value}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`flex flex-1 flex-col gap-2 p-2 transition-colors ${
              snapshot.isDraggingOver ? "bg-accent/50" : ""
            }`}
          >
            {leads.map((lead, index) => (
              <LeadCard
                key={lead.id}
                lead={lead}
                index={index}
                isAdmin={isAdmin}
                onOpen={onOpen}
              />
            ))}
            {provided.placeholder}
            {leads.length === 0 && (
              <div className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
                Нет лидов
              </div>
            )}
          </div>
        )}
      </Droppable>
    </div>
  );
}
