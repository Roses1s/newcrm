"use client";

import { useEffect, useRef, useState } from "react";
import { Draggable, Droppable } from "@hello-pangea/dnd";
import { Check, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MAX_STAGE_NAME, STAGE_COLORS, stageDot } from "@/lib/constants";
import type { BoardColumn, BoardLeadDTO } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LeadCard } from "./lead-card";

/**
 * Колонка доски = этап воронки. Шапка: точка цвета, название (двойной клик —
 * переименовать), счётчик, меню «⋯»; ниже — полоска цвета этапа и карточки.
 * Колонку можно перетаскивать за шапку (только на доске одного менеджера).
 */
export function Column({
  column,
  index,
  leads,
  totalCount,
  filtered,
  editable,
  onOpen,
  onPriority,
  onRename,
  onColor,
  onDelete,
}: {
  column: BoardColumn;
  /** Порядковый номер колонки (для перетаскивания колонок). */
  index: number;
  /** Видимые (после фильтров) лиды колонки. */
  leads: BoardLeadDTO[];
  /** Всего лидов в колонке без учёта фильтров. */
  totalCount: number;
  filtered: boolean;
  /** Можно менять этапы (доска одного менеджера). */
  editable: boolean;
  onOpen: (lead: BoardLeadDTO) => void;
  onPriority: (lead: BoardLeadDTO, priority: number) => void;
  onRename: (column: BoardColumn, name: string) => Promise<boolean>;
  onColor: (column: BoardColumn, color: string) => void;
  onDelete: (column: BoardColumn) => void;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <Draggable draggableId={`col:${column.key}`} index={index} isDragDisabled={!editable || editing}>
      {(dragProvided, dragSnapshot) => (
        <div
          ref={dragProvided.innerRef}
          {...dragProvided.draggableProps}
          data-stage-column={column.name}
          className={cn(
            // Колонки растягиваются на всю ширину (0.14.4): «Добавить этап» —
            // у правого края, под «Создать лид»; уже 18,25rem не сжимаются
            // (много этапов — доска прокручивается вбок).
            "flex min-w-[18.25rem] flex-1 basis-0 flex-col gap-2.5 rounded-[0.875rem]",
            dragSnapshot.isDragging && "bg-background/90 shadow-lg ring-2 ring-primary/40",
          )}
        >
          <div
            {...dragProvided.dragHandleProps}
            className={cn("flex flex-col gap-2.5 px-0.5 pt-1", editable && !editing && "cursor-grab")}
            title={editable ? "Перетащите, чтобы изменить порядок этапов" : undefined}
          >
            <div className="flex h-[1.625rem] items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className={`h-[0.5625rem] w-[0.5625rem] shrink-0 rounded-full ${stageDot(column.color)}`} />
                {editing ? (
                  <RenameInput
                    initial={column.name}
                    onCancel={() => setEditing(false)}
                    onSave={async (name) => {
                      const ok = await onRename(column, name);
                      if (ok) setEditing(false);
                    }}
                  />
                ) : (
                  <span
                    className="truncate text-[0.8125rem] font-[650] tracking-[-0.01em]"
                    onDoubleClick={() => editable && setEditing(true)}
                    title={editable ? "Двойной клик — переименовать" : column.name}
                  >
                    {column.name}
                  </span>
                )}
              </div>
              <span
                className="inline-flex h-[1.3125rem] min-w-[1.375rem] shrink-0 items-center justify-center rounded-[0.4375rem] bg-secondary px-1.5 font-mono text-[0.65625rem] text-muted-foreground"
                title={filtered ? "Найдено / всего в колонке" : "Лидов в колонке"}
              >
                {filtered ? `${leads.length} / ${totalCount}` : leads.length}
              </span>
              {editable && !editing && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="grid h-[1.625rem] w-[1.625rem] shrink-0 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-secondary hover:text-primary"
                    aria-label={`Действия с этапом «${column.name}»`}
                    title="Действия с этапом"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
                    <DropdownMenuItem onSelect={() => setTimeout(() => setEditing(true), 0)}>
                      <Pencil className="h-4 w-4" />
                      Переименовать
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                      Цвет
                    </DropdownMenuLabel>
                    <div className="grid grid-cols-5 gap-1.5 px-2 pb-2">
                      {Object.entries(STAGE_COLORS).map(([key, c]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => onColor(column, key)}
                          className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full",
                            c.dot,
                            column.color === key && "ring-2 ring-foreground ring-offset-1 ring-offset-background",
                          )}
                          title={c.label}
                          aria-label={`Цвет: ${c.label}`}
                        >
                          {column.color === key && <Check className="h-3.5 w-3.5 text-white" />}
                        </button>
                      ))}
                    </div>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => onDelete(column)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                      Удалить этап
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <div className={cn("h-0.5 rounded-full opacity-75", stageDot(column.color))} />
          </div>

          <Droppable droppableId={column.key} type="CARD">
            {(provided, snapshot) => (
              <div
                ref={provided.innerRef}
                {...provided.droppableProps}
                className={cn(
                  "-mx-1 flex flex-1 flex-col gap-2.5 rounded-xl px-1 pb-2 transition-colors",
                  snapshot.isDraggingOver && "bg-primary-soft/70",
                )}
              >
                {leads.map((lead, i) => (
                  <LeadCard key={lead.id} lead={lead} index={i} onOpen={onOpen} onPriority={onPriority} />
                ))}
                {provided.placeholder}
                {leads.length === 0 && !snapshot.isDraggingOver && (
                  <div className="rounded-[0.8125rem] border border-dashed border-line-strong py-7 text-center text-xs text-ink-3">
                    {filtered && totalCount > 0 ? "Ничего не найдено" : "Нет лидов"}
                  </div>
                )}
              </div>
            )}
          </Droppable>
        </div>
      )}
    </Draggable>
  );
}

/** Поле ввода названия этапа: Enter — сохранить, Esc — отмена. */
export function RenameInput({
  initial,
  placeholder,
  onSave,
  onCancel,
}: {
  initial: string;
  placeholder?: string;
  onSave: (name: string) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);
  const mountedRef = useRef(true);
  // Название, которое сервер отклонил (чтобы уход с поля не повторял ошибку).
  const failedRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    ref.current?.focus();
    ref.current?.select();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function save(fromBlur = false) {
    if (doneRef.current || busy) return;
    const name = value.trim();
    if (!name || name === initial || (fromBlur && name === failedRef.current)) {
      doneRef.current = true;
      onCancel();
      return;
    }
    setBusy(true);
    await onSave(name);
    if (!mountedRef.current) return;
    // Всё ещё на экране — значит, не сохранилось.
    failedRef.current = name;
    setBusy(false);
    requestAnimationFrame(() => ref.current?.focus());
  }

  return (
    <input
      ref={ref}
      value={value}
      maxLength={MAX_STAGE_NAME}
      placeholder={placeholder}
      disabled={busy}
      aria-label="Название этапа"
      onChange={(e) => setValue(e.target.value)}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          void save();
        } else if (e.key === "Escape") {
          e.preventDefault();
          doneRef.current = true;
          onCancel();
        }
      }}
      onBlur={() => void save(true)}
      className="h-7 min-w-0 flex-1 rounded-lg border border-primary bg-card px-2 text-[0.8125rem] font-semibold shadow-[0_0_0_0.1875rem_hsl(var(--primary-soft))] focus:outline-none"
    />
  );
}
