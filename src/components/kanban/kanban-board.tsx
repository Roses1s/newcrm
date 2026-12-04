"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Info, Plus, X } from "lucide-react";
import { DragDropContext, Droppable, type DropResult } from "@hello-pangea/dnd";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { createLeadMatcher, hasActiveFilters, moveWithHidden } from "@/lib/lead-filters";
import type { BoardColumn, LeadDTO, ManagerOption, StageDTO } from "@/lib/types";
import { normStageName } from "../../../prisma/stages-core";
import { Column, RenameInput } from "./column";
import { LeadFormDialog } from "./lead-form-dialog";
import { DeleteStageDialog } from "./delete-stage-dialog";
import { BoardKpi } from "./board-kpi";
import { useBoardSearch } from "@/components/board-search";
import { reorderLeads, setLeadPriority } from "@/actions/leads";
import { createStage, deleteStage, renameStage, reorderStages, setStageColor } from "@/actions/stages";
import { safe } from "@/lib/safe-action";

type Cards = Record<string, LeadDTO[]>;

function columnKeyOf(lead: LeadDTO, editable: boolean): string {
  return editable ? lead.stage.id : `n:${normStageName(lead.stage.name)}`;
}

function buildCards(leads: LeadDTO[], cols: BoardColumn[], editable: boolean): Cards {
  const cards: Cards = {};
  for (const c of cols) cards[c.key] = [];
  for (const lead of leads) {
    const key = columnKeyOf(lead, editable);
    if (cards[key]) cards[key].push(lead);
  }
  for (const c of cols) cards[c.key].sort((a, b) => a.position - b.position);
  return cards;
}

export function KanbanBoard({
  initialLeads,
  initialColumns,
  stagesByManager: initialStagesByManager,
  ownerId,
  isAdmin,
  managers,
  boardManager,
}: {
  initialLeads: LeadDTO[];
  initialColumns: BoardColumn[];
  /** Этапы менеджеров — для выбора этапа при создании лида. */
  stagesByManager: Record<string, StageDTO[]>;
  /** Чья доска (этапы можно менять); null — общая доска администратора. */
  ownerId: string | null;
  isAdmin: boolean;
  managers: ManagerOption[];
  /** Админ смотрит доску конкретного менеджера (null — все). */
  boardManager: ManagerOption | null;
}) {
  const editable = ownerId !== null;
  const managerFilterId = boardManager?.id ?? null;
  const [boardCols, setBoardCols] = useState<BoardColumn[]>(initialColumns);
  const [cards, setCards] = useState<Cards>(() => buildCards(initialLeads, initialColumns, editable));
  const [stagesByManager, setStagesByManager] = useState(initialStagesByManager);

  // Поиск — в шапке (поле в header.tsx, общее состояние через контекст board-search).
  const { query, setQuery } = useBoardSearch();
  const filters = useMemo(() => ({ query }), [query]);
  // Уходя со страницы, очищаем поиск.
  useEffect(() => () => setQuery(""), [setQuery]);

  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<BoardColumn | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const draggingRef = useRef(false);

  const filtered = hasActiveFilters(filters);
  // Все лиды доски (без фильтра поиска) — для плиток-показателей.
  const allLeads = useMemo(() => Object.values(cards).flat(), [cards]);
  const stageAdminId = isAdmin ? ownerId ?? undefined : undefined;

  // Видимые карточки по колонкам (с учётом поиска).
  const visible = useMemo<Cards>(() => {
    if (!filtered) return cards;
    const match = createLeadMatcher(filters);
    const out: Cards = {};
    for (const key of Object.keys(cards)) out[key] = cards[key].filter(match);
    return out;
  }, [cards, filters, filtered]);

  const totalCount = useMemo(
    () => Object.values(cards).reduce((acc, list) => acc + list.length, 0),
    [cards],
  );
  const shownCount = useMemo(
    () => Object.values(visible).reduce((acc, list) => acc + list.length, 0),
    [visible],
  );

  // Активные менеджеры — для назначения в форме лида.
  const activeManagers = useMemo(() => managers.filter((m) => m.isActive), [managers]);

  /** Этапы владельца доски изменились — обновляем список для формы лида. */
  function syncOwnerStages(cols: BoardColumn[]) {
    if (!ownerId) return;
    setStagesByManager((prev) => ({
      ...prev,
      [ownerId]: cols.map((c, position) => ({
        id: c.stageId!,
        name: c.name,
        color: c.color,
        position,
        ownerId,
      })),
    }));
  }

  function showError(msg: string) {
    setSaveError(msg);
  }

  function handleOpen(lead: LeadDTO) {
    // Игнорируем клик, если он произошёл сразу после перетаскивания.
    if (draggingRef.current) return;
    router.push(`/leads/${lead.id}`);
  }

  /** Новый лид — добавляем на доску (если он относится к текущей доске). */
  function handleCreated(lead: LeadDTO) {
    setCreateOpen(false);
    if (managerFilterId && lead.assignedManager.id !== managerFilterId) return;
    const key = columnKeyOf(lead, editable);
    if (!editable && !boardCols.some((c) => c.key === key)) {
      // Новое название этапа на общей доске — проще перечитать доску.
      router.refresh();
      return;
    }
    setCards((prev) => {
      const col = [...(prev[key] ?? [])];
      col.splice(Math.min(lead.position, col.length), 0, lead);
      return { ...prev, [key]: col };
    });
  }

  function handlePriority(lead: LeadDTO, priority: number) {
    if (lead.priority === priority) return;
    const patch = (p: number) =>
      setCards((prev) => {
        const next: Cards = {};
        for (const k of Object.keys(prev)) {
          next[k] = prev[k].map((l) => (l.id === lead.id ? { ...l, priority: p } : l));
        }
        return next;
      });
    patch(priority);
    setSaveError(null);
    startTransition(async () => {
      const res = await safe(setLeadPriority)(lead.id, priority);
      if (!res.ok) {
        patch(lead.priority);
        showError(res.error ?? "Не удалось сохранить приоритет");
      }
    });
  }

  // ---- Этапы -------------------------------------------------------------

  async function handleAddStage(name: string) {
    const res = await safe(createStage)({ managerId: stageAdminId, name });
    if (!res.ok) {
      showError(res.error);
      return;
    }
    const col: BoardColumn = {
      key: res.stage.id,
      stageId: res.stage.id,
      name: res.stage.name,
      color: res.stage.color,
    };
    const next = [...boardCols, col];
    setBoardCols(next);
    setCards((prev) => ({ ...prev, [col.key]: [] }));
    syncOwnerStages(next);
    setAdding(false);
    setSaveError(null);
  }

  async function handleRename(column: BoardColumn, name: string): Promise<boolean> {
    if (!column.stageId) return false;
    const res = await safe(renameStage)(column.stageId, name);
    if (!res.ok) {
      showError(res.error);
      return false;
    }
    const next = boardCols.map((c) => (c.key === column.key ? { ...c, name } : c));
    setBoardCols(next);
    setCards((prev) => ({
      ...prev,
      [column.key]: (prev[column.key] ?? []).map((l) => ({ ...l, stage: { ...l.stage, name } })),
    }));
    syncOwnerStages(next);
    setSaveError(null);
    return true;
  }

  function handleColor(column: BoardColumn, color: string) {
    if (!column.stageId || column.color === color) return;
    const previous = boardCols;
    const next = boardCols.map((c) => (c.key === column.key ? { ...c, color } : c));
    setBoardCols(next);
    syncOwnerStages(next);
    startTransition(async () => {
      const res = await safe(setStageColor)(column.stageId!, color);
      if (!res.ok) {
        setBoardCols(previous);
        syncOwnerStages(previous);
        showError(res.error);
      }
    });
  }

  async function handleDeleteConfirmed(column: BoardColumn, targetKey: string | null) {
    if (!column.stageId) return "Этап не найден";
    const target = targetKey ? boardCols.find((c) => c.key === targetKey) ?? null : null;
    const res = await safe(deleteStage)(column.stageId, target?.stageId ?? null);
    if (!res.ok) return res.error;

    const next = boardCols.filter((c) => c.key !== column.key);
    setBoardCols(next);
    setCards((prev) => {
      const out: Cards = { ...prev };
      const movedLeads = out[column.key] ?? [];
      delete out[column.key];
      if (target && movedLeads.length) {
        const base = out[target.key] ?? [];
        out[target.key] = [
          ...base,
          ...movedLeads.map((l, i) => ({
            ...l,
            stage: { id: target.stageId!, name: target.name, color: target.color },
            position: base.length + i,
          })),
        ];
      }
      return out;
    });
    syncOwnerStages(next);
    setDeleting(null);
    return null;
  }

  // ---- Перетаскивание ------------------------------------------------------

  function onDragEnd(result: DropResult) {
    const { source, destination, type } = result;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) {
      return;
    }

    draggingRef.current = true;
    setTimeout(() => {
      draggingRef.current = false;
    }, 150);

    if (type === "COLUMN") {
      if (!editable) return;
      const previous = boardCols;
      const next = [...boardCols];
      const [movedCol] = next.splice(source.index, 1);
      next.splice(destination.index, 0, movedCol);
      setBoardCols(next);
      syncOwnerStages(next);
      setSaveError(null);
      startTransition(async () => {
        const res = await safe(reorderStages)({
          managerId: stageAdminId,
          ids: next.map((c) => c.stageId!),
        });
        if (!res.ok) {
          setBoardCols(previous);
          syncOwnerStages(previous);
          showError(res.error);
        }
      });
      return;
    }

    const sameColumn = source.droppableId === destination.droppableId;
    const moved = moveWithHidden({
      fullSource: cards[source.droppableId],
      fullDest: cards[destination.droppableId],
      sameColumn,
      visibleSource: visible[source.droppableId],
      visibleDest: visible[destination.droppableId],
      sourceIndex: source.index,
      destIndex: destination.index,
    });

    const next: Cards = { ...cards };
    next[source.droppableId] = moved.source;
    next[destination.droppableId] = moved.dest;

    // Обновляем этап у перенесённой карточки (для поиска и страницы лида).
    const destCol = boardCols.find((c) => c.key === destination.droppableId)!;
    next[destination.droppableId] = next[destination.droppableId].map((l, index) => {
      const sameStage = columnKeyOf(l, editable) === destCol.key;
      if (sameStage && l.position === index) return l;
      return {
        ...l,
        position: index,
        stage: sameStage
          ? l.stage
          : { id: destCol.stageId ?? l.stage.id, name: destCol.name, color: destCol.color },
      };
    });
    if (!sameColumn) {
      next[source.droppableId] = next[source.droppableId].map((l, index) =>
        l.position === index ? l : { ...l, position: index },
      );
    }

    const previous = cards;
    setCards(next);
    setSaveError(null);

    // Сохраняем в БД полный порядок затронутых колонок.
    const colRef = (key: string) => {
      const c = boardCols.find((x) => x.key === key)!;
      return c.stageId ? { stageId: c.stageId } : { stageName: c.name };
    };
    const updates: { stageId?: string; stageName?: string; ids: string[] }[] = [];
    if (!sameColumn) {
      updates.push({ ...colRef(source.droppableId), ids: next[source.droppableId].map((l) => l.id) });
    }
    updates.push({
      ...colRef(destination.droppableId),
      ids: next[destination.droppableId].map((l) => l.id),
    });

    startTransition(async () => {
      const res = await safe(reorderLeads)(updates);
      if (!res.ok) {
        // Откатываем, если сервер отказал.
        setCards(previous);
        showError(res.error ?? "Не удалось сохранить порядок");
      }
    });
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-[1.1875rem] font-bold tracking-[-0.02em]">Воронка лидов</h1>
          {boardManager && (
            <span className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-primary-soft pl-3 pr-1 text-[0.8125rem] text-primary-ink">
              <span className="truncate">
                Доска: <span className="font-medium">{boardManager.name}</span>
                {!boardManager.isActive && (
                  <span className="text-muted-foreground"> (отключён)</span>
                )}
              </span>
              <Link
                href="/leads"
                className="rounded-full p-1 text-primary-ink/70 hover:bg-card hover:text-primary-ink"
                title="Вернуться ко всем менеджерам"
                aria-label="Вернуться ко всем менеджерам"
              >
                <X className="h-3.5 w-3.5" />
              </Link>
            </span>
          )}
          {isAdmin && !boardManager && (
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5 shrink-0" />
              <span>У каждого менеджера свои этапы — чтобы изменить их, откройте его доску:</span>
              <NativeSelect
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    router.push(`/leads?manager=${encodeURIComponent(e.target.value)}`);
                  }
                }}
                className="h-8 w-auto rounded-full py-0 text-xs"
                aria-label="Открыть доску менеджера"
              >
                <option value="">Выберите менеджера</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.isActive ? m.name : `${m.name} (отключён)`}
                  </option>
                ))}
              </NativeSelect>
            </span>
          )}
          {filtered && (
            <span className="text-[0.8125rem] text-muted-foreground">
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
        <Button size="sm" onClick={() => setCreateOpen(true)} className="shrink-0">
          <Plus className="h-4 w-4" />
          Создать лид
        </Button>
      </div>

      <BoardKpi leads={allLeads} stagesCount={boardCols.length} />

      <DragDropContext onDragEnd={onDragEnd}>
        <Droppable droppableId="board" type="COLUMN" direction="horizontal">
          {(provided) => (
            <div
              ref={provided.innerRef}
              {...provided.droppableProps}
              className="kanban-scroll flex min-h-0 flex-1 items-stretch gap-3 overflow-x-auto pb-3"
            >
              {boardCols.map((col, index) => (
                <Column
                  key={col.key}
                  column={col}
                  index={index}
                  leads={visible[col.key] ?? []}
                  totalCount={cards[col.key]?.length ?? 0}
                  filtered={filtered}
                  editable={editable}
                  onOpen={handleOpen}
                  onPriority={handlePriority}
                  onRename={handleRename}
                  onColor={handleColor}
                  onDelete={(c) => setDeleting(c)}
                />
              ))}
              {provided.placeholder}
              {editable && (
                <div className="w-64 shrink-0 pt-1">
                  {adding ? (
                    <div className="flex items-center gap-2 rounded-[0.625rem] bg-card px-2 py-1.5 shadow-xs">
                      <RenameInput
                        initial=""
                        placeholder="Название этапа"
                        onCancel={() => setAdding(false)}
                        onSave={handleAddStage}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAdding(true)}
                      className="flex h-9 w-full items-center gap-2 rounded-[0.625rem] border border-dashed border-transparent px-2.5 text-[0.78125rem] text-ink-3 transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-primary"
                    >
                      <Plus className="h-4 w-4" />
                      Добавить этап
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </Droppable>
      </DragDropContext>

      <LeadFormDialog
        open={createOpen}
        isAdmin={isAdmin}
        managers={activeManagers}
        defaultManagerId={managerFilterId}
        stagesByManager={stagesByManager}
        onSaved={handleCreated}
        onCancel={() => setCreateOpen(false)}
      />

      <DeleteStageDialog
        column={deleting}
        columns={boardCols}
        leadsCount={deleting ? cards[deleting.key]?.length ?? 0 : 0}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setDeleting(null)}
      />

      {pending && (
        <div className="pointer-events-none fixed bottom-4 right-4 rounded-full bg-foreground px-3.5 py-1.5 text-xs font-semibold text-background shadow-lg">
          Сохранение…
        </div>
      )}
      {saveError && !pending && (
        <button
          type="button"
          onClick={() => setSaveError(null)}
          className="fixed bottom-4 right-4 z-50 rounded-full bg-destructive px-3.5 py-1.5 text-xs font-semibold text-destructive-foreground shadow-lg"
        >
          {saveError} ✕
        </button>
      )}
    </div>
  );
}
