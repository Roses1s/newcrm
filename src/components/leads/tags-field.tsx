"use client";

// Теги лида (как виджет тегов в макете): выбранные теги пилюлями с крестиком,
// в выпадающем списке — поиск, выбор галочкой, создание тега с цветом и
// удаление тега из набора менеджера.

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, Trash2, X } from "lucide-react";
import { TagChip } from "@/components/tag-chip";
import { createLeadTag, deleteTag, toggleLeadTag } from "@/actions/tags";
import { MAX_TAG_NAME, STAGE_COLORS, tagHex } from "@/lib/constants";
import { safe } from "@/lib/safe-action";
import { trackSave } from "@/lib/save-state";
import { cn } from "@/lib/utils";
import type { TagDTO } from "@/lib/types";

const COLORS = Object.keys(STAGE_COLORS);

export function TagsField({
  leadId,
  value,
  allTags,
  canEdit,
}: {
  leadId: string;
  /** Теги лида. */
  value: TagDTO[];
  /** Набор тегов ответственного менеджера. */
  allTags: TagDTO[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(value);
  const [tags, setTags] = useState(allTags);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [color, setColor] = useState(COLORS[1]);
  const [confirmDelete, setConfirmDelete] = useState<TagDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => setSelected(value), [value]);
  useEffect(() => setTags(allTags), [allTags]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setConfirmDelete(null);
    }
  }, [open]);

  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  const found = tags.filter((t) => !q || t.name.toLowerCase().includes(q));
  const exact = tags.find((t) => t.name.toLowerCase() === q);
  const isOn = (id: string) => selected.some((t) => t.id === id);

  function toggle(tag: TagDTO) {
    const on = !isOn(tag.id);
    const prev = selected;
    setSelected(on ? [...selected, tag] : selected.filter((t) => t.id !== tag.id));
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(toggleLeadTag)(leadId, tag.id, on));
      if (!res.ok) {
        setSelected(prev);
        setError(res.error);
        return;
      }
      setSelected(res.tags);
      router.refresh();
    });
  }

  function create() {
    if (!q || exact || pending) return;
    const name = query.trim().replace(/\s+/g, " ");
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(createLeadTag)({ leadId, name, color }));
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setTags((list) => [...list, res.tag]);
      setSelected(res.tags);
      setQuery("");
      router.refresh();
    });
  }

  function remove(tag: TagDTO) {
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(deleteTag)(tag.id));
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setTags((list) => list.filter((t) => t.id !== tag.id));
      setSelected((list) => list.filter((t) => t.id !== tag.id));
      setConfirmDelete(null);
      router.refresh();
    });
  }

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1" data-tags-field>
      <div className="flex min-h-7 flex-wrap items-center gap-1 px-2 py-0.5">
        {selected.map((tag) => (
          <TagChip key={tag.id} tag={tag} size="md">
            {canEdit && (
              <button
                type="button"
                className="tag-chip-remove"
                aria-label={`Убрать тег «${tag.name}»`}
                title="Убрать тег"
                disabled={pending}
                onClick={() => toggle(tag)}
              >
                <X className="h-2.5 w-2.5" strokeWidth={2.6} />
              </button>
            )}
          </TagChip>
        ))}
        {canEdit ? (
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            data-tags-add
            className="inline-flex h-[1.375rem] items-center gap-1 rounded-full border border-dashed border-line-strong px-2 text-[0.6875rem] font-semibold text-ink-3 transition-colors hover:border-primary hover:text-primary-ink"
          >
            <Plus className="h-3 w-3" strokeWidth={2.4} />
            {selected.length ? "Тег" : "Добавить тег"}
          </button>
        ) : (
          selected.length === 0 && <span className="text-[0.78125rem] text-ink-4">—</span>
        )}
        {pending && <Loader2 className="h-3 w-3 animate-spin text-ink-3" />}
      </div>
      {error && <p className="px-2 pt-0.5 text-xs font-medium text-destructive">{error}</p>}

      {open && (
        <div
          className="absolute left-0 top-full z-40 mt-1.5 w-[17rem] max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-1.5 shadow-lg"
          data-tags-pop
        >
          <input
            autoFocus
            value={query}
            maxLength={MAX_TAG_NAME}
            placeholder="Найти или создать тег"
            aria-label="Найти или создать тег"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (exact) toggle(exact);
                else create();
              }
            }}
            className="h-8 w-full rounded-lg border bg-card px-2.5 text-[0.8125rem] focus:border-primary focus:outline-none focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)]"
          />
          <div className="mt-1 max-h-56 overflow-y-auto" role="listbox" aria-multiselectable="true">
            {found.map((tag) => {
              const on = isOn(tag.id);
              const asking = confirmDelete?.id === tag.id;
              if (asking) {
                return (
                  <div key={tag.id} className="my-0.5 rounded-lg bg-destructive-soft px-2 py-1.5 text-xs text-destructive">
                    <div>
                      Удалить тег «{tag.name}»? Он снимется со всех лидов менеджера.
                    </div>
                    <div className="mt-1.5 flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="h-6 rounded-md border bg-card px-2 font-semibold text-foreground"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => remove(tag)}
                        data-tag-delete-confirm
                        className="h-6 rounded-md bg-destructive px-2 font-semibold text-destructive-foreground"
                      >
                        Удалить
                      </button>
                    </div>
                  </div>
                );
              }
              return (
                <div key={tag.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    disabled={pending}
                    onClick={() => toggle(tag)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-surface-hover"
                  >
                    <span
                      className={cn(
                        "grid h-4 w-4 shrink-0 place-items-center rounded-[0.3125rem] border",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-line-strong",
                      )}
                    >
                      {on && <Check className="h-3 w-3" strokeWidth={3} />}
                    </span>
                    <TagChip tag={tag} size="md" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Удалить тег «${tag.name}»`}
                    title="Удалить тег у всех лидов"
                    onClick={() => setConfirmDelete(tag)}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-ink-4 opacity-0 transition-opacity hover:bg-destructive-soft hover:text-destructive focus:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
            {found.length === 0 && !q && (
              <p className="px-2 py-2 text-xs text-ink-3">Тегов пока нет — введите название нового.</p>
            )}
          </div>

          {q && !exact && (
            <div className="mt-1 border-t pt-1.5">
              <div className="flex flex-wrap gap-1 px-1" role="group" aria-label="Цвет нового тега">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={color === c}
                    aria-label={`Цвет: ${STAGE_COLORS[c].label}`}
                    title={STAGE_COLORS[c].label}
                    onClick={() => setColor(c)}
                    style={{ background: tagHex(c) }}
                    className={cn(
                      "h-[1.125rem] w-[1.125rem] rounded-full ring-offset-2 ring-offset-popover transition-shadow",
                      color === c && "ring-2 ring-primary",
                    )}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={create}
                disabled={pending}
                data-tag-create
                className="mt-1.5 flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[0.8125rem] font-semibold text-primary-ink hover:bg-primary-soft"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.4} />
                <span className="truncate">Создать «{query.trim()}»</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
