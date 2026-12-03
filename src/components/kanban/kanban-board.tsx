"use client";

import { useState, useRef, useTransition } from "react";
import { Plus } from "lucide-react";
import {
  DragDropContext,
  type DropResult,
} from "@hello-pangea/dnd";
import { STAGES } from "@/lib/constants";
import type { LeadDTO, LeadStage } from "@/lib/types";
import { Column } from "./column";
import { LeadModal } from "./lead-modal";
import { LeadFormDialog } from "./lead-form-dialog";
import { reorderLeads } from "@/actions/leads";

export function KanbanBoard({
  initialLeads,
  isAdmin,
  managers,
}: {
  initialLeads: LeadDTO[];
  isAdmin: boolean;
  managers: { id: string; name: string }[];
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
  const [form, setForm] = useState<{
    open: boolean;
    mode: "create" | "edit";
    lead?: LeadDTO;
  }>({ open: false, mode: "create" });
  const [pending, startTransition] = useTransition();
  const draggingRef = useRef(false);
  const editReturnRef = useRef<LeadDTO | null>(null);

  function handleOpen(lead: LeadDTO) {
    // Игнорируем клик, если он произошёл сразу после перетаскивания.
    if (draggingRef.current) return;
    setSelected(lead);
  }

  function openCreate() {
    setForm({ open: true, mode: "create" });
  }

  function openEdit(lead: LeadDTO) {
    editReturnRef.current = lead;
    setSelected(null);
    setForm({ open: true, mode: "edit", lead });
  }

  function handleFormCancelled() {
    setForm((f) => ({ ...f, open: false }));
    if (editReturnRef.current) setSelected(editReturnRef.current);
    editReturnRef.current = null;
  }

  /** Вставляет/обновляет лид в локальном состоянии доски. */
  function upsertLead(lead: LeadDTO) {
    setColumns((prev) => {
      const next: Record<string, LeadDTO[]> = {};
      for (const k of Object.keys(prev)) {
        next[k] = prev[k].filter((l) => l.id !== lead.id);
      }
      const col = next[lead.stage] ||= [];
      const idx = Math.min(lead.position, col.length);
      col.splice(idx, 0, lead);
      return next;
    });
  }

  function handleFormSaved(lead: LeadDTO) {
    setForm((f) => ({ ...f, open: false }));
    upsertLead(lead);
    setSelected(lead);
    editReturnRef.current = null;
  }

  function handleDeleted(id: string) {
    setSelected(null);
    setColumns((prev) => {
      const next: Record<string, LeadDTO[]> = {};
      for (const k of Object.keys(prev)) {
        next[k] = prev[k].filter((l) => l.id !== id);
      }
      return next;
    });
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
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          Создать лид
        </button>
      </div>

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

      <LeadModal
        lead={selected}
        onClose={() => setSelected(null)}
        onEdit={openEdit}
        onDeleted={handleDeleted}
      />

      <LeadFormDialog
        open={form.open}
        mode={form.mode}
        lead={form.lead}
        isAdmin={isAdmin}
        managers={managers}
        onSaved={handleFormSaved}
        onCancel={handleFormCancelled}
      />

      {pending && (
        <div className="pointer-events-none fixed bottom-4 right-4 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-lg">
          Сохранение…
        </div>
      )}
    </>
  );
}
