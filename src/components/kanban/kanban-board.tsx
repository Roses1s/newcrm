"use client";

import { useState, useRef, useTransition } from "react";
import {
  DragDropContext,
  type DropResult,
} from "@hello-pangea/dnd";
import { STAGES } from "@/lib/constants";
import type { LeadDTO, LeadStage } from "@/lib/types";
import { Column } from "./column";
import { LeadModal } from "./lead-modal";
import { reorderLeads } from "@/actions/leads";

export function KanbanBoard({
  initialLeads,
  isAdmin,
}: {
  initialLeads: LeadDTO[];
  isAdmin: boolean;
}) {
  const [columns, setColumns] = useState<Record<string, LeadDTO[]>>(() => {
    const cols: Record<string, LeadDTO[]> = {};
    for (const s of STAGES) cols[s.value] = [];
    for (const lead of initialLeads) {
      (cols[lead.stage] ||= []).push(lead);
    }
    for (const s of STAGES) {
      cols[s.value].sort((a, b) => a.position - b.position);
    }
    return cols;
  });

  const [selected, setSelected] = useState<LeadDTO | null>(null);
  const [pending, startTransition] = useTransition();
  const draggingRef = useRef(false);

  function handleOpen(lead: LeadDTO) {
    // Игнорируем клик, если он произошёл сразу после перетаскивания.
    if (draggingRef.current) return;
    setSelected(lead);
  }

  function onDragEnd(result: DropResult) {
    const { source, destination } = result;
    if (!destination) return;
    if (
      source.droppableId === destination.droppableId &&
      source.index === destination.index
    ) {
      return;
    }

    draggingRef.current = true;
    setTimeout(() => {
      draggingRef.current = false;
    }, 150);

    setColumns((prev) => {
      const next: Record<string, LeadDTO[]> = { ...prev };
      const sourceItems = Array.from(next[source.droppableId]);
      const [moved] = sourceItems.splice(source.index, 1);

      const destItems =
        source.droppableId === destination.droppableId
          ? sourceItems
          : Array.from(next[destination.droppableId]);

      destItems.splice(destination.index, 0, moved);

      next[source.droppableId] = sourceItems;
      next[destination.droppableId] = destItems;

      // Формируем обновления для БД (затронутые колонки).
      const updates: { stage: LeadStage; ids: string[] }[] = [];
      if (source.droppableId !== destination.droppableId) {
        updates.push({
          stage: source.droppableId as LeadStage,
          ids: next[source.droppableId].map((l) => l.id),
        });
      }
      updates.push({
        stage: destination.droppableId as LeadStage,
        ids: next[destination.droppableId].map((l) => l.id),
      });

      startTransition(async () => {
        await reorderLeads(updates);
      });

      return next;
    });
  }

  return (
    <>
      <DragDropContext onDragEnd={onDragEnd}>
        <div className="kanban-scroll flex h-full gap-4 overflow-x-auto pb-3">
          {STAGES.map((stage) => (
            <Column
              key={stage.value}
              stage={stage}
              leads={columns[stage.value]}
              isAdmin={isAdmin}
              onOpen={handleOpen}
            />
          ))}
        </div>
      </DragDropContext>

      <LeadModal lead={selected} onClose={() => setSelected(null)} />

      {pending && (
        <div className="pointer-events-none fixed bottom-4 right-4 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-lg">
          Сохранение…
        </div>
      )}
    </>
  );
}
