"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { DragDropContext, type DropResult } from "@hello-pangea/dnd";
import { Button } from "@/components/ui/button";
import { STAGES } from "@/lib/constants";
import { createLeadMatcher, hasActiveFilters, moveWithHidden } from "@/lib/lead-filters";
import type { LeadDTO, LeadStage, ManagerOption } from "@/lib/types";
import { Column } from "./column";
import { LeadFormDialog } from "./lead-form-dialog";
import { useBoardSearch } from "@/components/board-search";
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
  boardManager,
}: {
  initialLeads: LeadDTO[];
  isAdmin: boolean;
  managers: ManagerOption[];
  /** Админ смотрит доску конкретного менеджера (null — все). */
  boardManager: ManagerOption | null;
}) {
  const managerFilterId = boardManager?.id ?? null;
  const [columns, setColumns] = useState<Columns>(() => buildColumns(initialLeads));

  // Поиск — в шапке страницы (общее состояние через контекст).
  const { query, setQuery } = useBoardSearch();
  const filters = useMemo(() => ({ query }), [query]);
  // Уходя со страницы, очищаем поиск.
  useEffect(() => () => setQuery(""), [setQuery]);

  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const draggingRef = useRef(false);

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
    router.push(`/leads/${lead.id}`);
  }

  /** Новый лид — добавляем на доску (если он относится к текущему фильтру). */
  function handleCreated(lead: LeadDTO) {
    setCreateOpen(false);
    if (managerFilterId && lead.assignedManager.id !== managerFilterId) return;
    setColumns((prev) => {
      const next: Columns = { ...prev };
      const col = [...(next[lead.stage] ?? [])];
      col.splice(Math.min(lead.position, col.length), 0, lead);
      next[lead.stage] = col;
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
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-2xl font-semibold">Лиды</h1>
          {boardManager && (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted py-1 pl-3 pr-1 text-sm">
              <span className="truncate">
                Доска: <span className="font-medium">{boardManager.name}</span>
                {!boardManager.isActive && (
                  <span className="text-muted-foreground"> (отключён)</span>
                )}
              </span>
              <Link
                href="/leads"
                className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                title="Вернуться ко всем менеджерам"
                aria-label="Вернуться ко всем менеджерам"
              >
                <X className="h-3.5 w-3.5" />
              </Link>
            </span>
          )}
          {filtered && (
            <span className="text-sm text-muted-foreground">
              Найдено: <span className="font-medium text-foreground">{shownCount}</span> из{" "}
              {totalCount}
              <button
                type="button"
                onClick={() => setQuery("")}
                className="ml-2 underline-offset-2 hover:text-foreground hover:underline"
              >
                Сбросить
              </button>
            </span>
          )}
        </div>
        <Button onClick={() => setCreateOpen(true)}>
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

      <LeadFormDialog
        open={createOpen}
        mode="create"
        isAdmin={isAdmin}
        managers={activeManagers}
        onSaved={handleCreated}
        onCancel={() => setCreateOpen(false)}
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
