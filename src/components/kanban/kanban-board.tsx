"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { DragDropContext, type DropResult } from "@hello-pangea/dnd";
import { Button } from "@/components/ui/button";
import { STAGES } from "@/lib/constants";
import {
  EMPTY_FILTERS,
  createLeadMatcher,
  hasActiveFilters,
  moveWithHidden,
  type LeadFilters,
} from "@/lib/lead-filters";
import type { LeadDTO, LeadStage, ManagerOption } from "@/lib/types";
import { Column } from "./column";
import { LeadModal } from "./lead-modal";
import { LeadFormDialog } from "./lead-form-dialog";
import { BoardFilters } from "./board-filters";
import { reorderLeads } from "@/actions/leads";

type Columns = Record<string, LeadDTO[]>;

function buildColumns(leads: LeadDTO[]): Columns {
  const cols: Columns = {};
  for (const s of STAGES) cols[s.value] = [];
  for (const lead of leads) (cols[lead.stage] ||= []).push(lead);
  for (const s of STAGES) cols[s.value].sort((a, b) => a.position - b.position);
  return cols;
}

export function KanbanBoard({
  initialLeads,
  isAdmin,
  managers,
  managerFilterId,
}: {
  initialLeads: LeadDTO[];
  isAdmin: boolean;
  managers: ManagerOption[];
  /** Админ смотрит доску конкретного менеджера (null — все). */
  managerFilterId: string | null;
}) {
  const [columns, setColumns] = useState<Columns>(() => buildColumns(initialLeads));
  const [filters, setFilters] = useState<LeadFilters>(EMPTY_FILTERS);

  const [selected, setSelected] = useState<LeadDTO | null>(null);
  const [form, setForm] = useState<{
    open: boolean;
    mode: "create" | "edit";
    lead?: LeadDTO;
  }>({ open: false, mode: "create" });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const draggingRef = useRef(false);
  const editReturnRef = useRef<LeadDTO | null>(null);

  const filtered = hasActiveFilters(filters);

  // Видимые карточки по колонкам (с учётом поиска и фильтров).
  const visible = useMemo<Columns>(() => {
    if (!filtered) return columns;
    const match = createLeadMatcher(filters);
    const out: Columns = {};
    for (const key of Object.keys(columns)) out[key] = columns[key].filter(match);
    return out;
  }, [columns, filters, filtered]);

  const totalCount = useMemo(
    () => Object.values(columns).reduce((acc, list) => acc + list.length, 0),
    [columns],
  );
  const shownCount = useMemo(
    () => Object.values(visible).reduce((acc, list) => acc + list.length, 0),
    [visible],
  );

  // Активные менеджеры — для назначения в форме лида.
  const activeManagers = useMemo(() => managers.filter((m) => m.isActive), [managers]);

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

  function removeFromColumns(prev: Columns, id: string): Columns {
    const next: Columns = {};
    for (const k of Object.keys(prev)) next[k] = prev[k].filter((l) => l.id !== id);
    return next;
  }

  /** Вставляет/обновляет лид в локальном состоянии доски. */
  function upsertLead(lead: LeadDTO) {
    setColumns((prev) => {
      const next = removeFromColumns(prev, lead.id);
      const col = (next[lead.stage] ||= []);
      col.splice(Math.min(lead.position, col.length), 0, lead);
      return next;
    });
  }

  function handleFormSaved(lead: LeadDTO) {
    setForm((f) => ({ ...f, open: false }));
    editReturnRef.current = null;

    // Админ смотрит доску одного менеджера, а лид назначен другому — убираем с доски.
    if (managerFilterId && lead.assignedManager.id !== managerFilterId) {
      setColumns((prev) => removeFromColumns(prev, lead.id));
      setSelected(null);
      return;
    }
    upsertLead(lead);
    setSelected(lead);
  }

  /** По лиду создана заявка — увеличиваем счётчик на карточке и в открытом окне. */
  function handleOrderCreated(leadId: string) {
    const bump = (l: LeadDTO) =>
      l.id === leadId ? { ...l, ordersCount: l.ordersCount + 1 } : l;
    setColumns((prev) => {
      const next: Columns = {};
      for (const k of Object.keys(prev)) next[k] = prev[k].map(bump);
      return next;
    });
    setSelected((prev) => (prev ? bump(prev) : prev));
  }

  function handleDeleted(id: string) {
    setSelected(null);
    setColumns((prev) => removeFromColumns(prev, id));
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

    const sameColumn = source.droppableId === destination.droppableId;
    const moved = moveWithHidden({
      fullSource: columns[source.droppableId],
      fullDest: columns[destination.droppableId],
      sameColumn,
      visibleSource: visible[source.droppableId],
      visibleDest: visible[destination.droppableId],
      sourceIndex: source.index,
      destIndex: destination.index,
    });

    const next: Columns = { ...columns };
    next[source.droppableId] = moved.source;
    next[destination.droppableId] = moved.dest;

    // Обновляем этап у перенесённой карточки (для поиска/формы редактирования).
    const destStage = destination.droppableId as LeadStage;
    next[destination.droppableId] = next[destination.droppableId].map((l, index) =>
      l.stage === destStage && l.position === index ? l : { ...l, stage: destStage, position: index },
    );
    if (!sameColumn) {
      next[source.droppableId] = next[source.droppableId].map((l, index) =>
        l.position === index ? l : { ...l, position: index },
      );
    }

    const previous = columns;
    setColumns(next);
    setSaveError(null);

    // Сохраняем в БД полный порядок затронутых колонок.
    const updates: { stage: LeadStage; ids: string[] }[] = [];
    if (!sameColumn) {
      updates.push({
        stage: source.droppableId as LeadStage,
        ids: next[source.droppableId].map((l) => l.id),
      });
    }
    updates.push({ stage: destStage, ids: next[destination.droppableId].map((l) => l.id) });

    startTransition(async () => {
      const res = await reorderLeads(updates);
      if (!res.ok) {
        // Откатываем, если сервер отказал.
        setColumns(previous);
        setSaveError(res.error ?? "Не удалось сохранить порядок");
      }
    });
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BoardFilters
          filters={filters}
          onChange={setFilters}
          shown={shownCount}
          total={totalCount}
        />
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Создать лид
        </Button>
      </div>

      <DragDropContext onDragEnd={onDragEnd}>
        <div className="kanban-scroll flex min-h-0 flex-1 gap-4 overflow-x-auto pb-3">
          {STAGES.map((stage) => (
            <Column
              key={stage.value}
              stage={stage}
              leads={visible[stage.value]}
              totalCount={columns[stage.value].length}
              filtered={filtered}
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
        onOrderCreated={handleOrderCreated}
      />

      <LeadFormDialog
        open={form.open}
        mode={form.mode}
        lead={form.lead}
        isAdmin={isAdmin}
        managers={activeManagers}
        onSaved={handleFormSaved}
        onCancel={handleFormCancelled}
      />

      {pending && (
        <div className="pointer-events-none fixed bottom-4 right-4 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-lg">
          Сохранение…
        </div>
      )}
      {saveError && !pending && (
        <button
          type="button"
          onClick={() => setSaveError(null)}
          className="fixed bottom-4 right-4 rounded-md bg-destructive px-3 py-1.5 text-xs font-medium text-destructive-foreground shadow-lg"
        >
          {saveError} ✕
        </button>
      )}
    </div>
  );
}
