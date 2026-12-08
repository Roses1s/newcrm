"use client";

import { useState, useTransition } from "react";
import { Ban, Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createRefusalReason, deleteRefusalReason, updateRefusalReason } from "@/actions/refusal";
import { safe } from "@/lib/safe-action";
import type { RefusalReasonDTO } from "@/lib/types";

type Res = { ok: true; reasons: RefusalReasonDTO[] } | { ok: false; error?: string };

/**
 * «Настройки → Причины отказа» (0.19.1, только Admin): добавить,
 * переименовать, «нужен комментарий», удалить. Лиды, уже отправленные в
 * отказ, хранят причину текстом — правка списка их не меняет.
 */
export function RefusalReasonsSettings({ initial }: { initial: RefusalReasonDTO[] }) {
  const [reasons, setReasons] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newName, setNewName] = useState("");
  const [newNeedComment, setNewNeedComment] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<Res>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        setError(res.error ?? "Не удалось сохранить");
        return;
      }
      setReasons(res.reasons);
      after?.();
    });
  }

  return (
    <Card className="max-w-2xl px-5 py-4" data-refusal-reasons>
      <h2 className="flex items-center gap-2 text-[0.9375rem] font-bold tracking-[-0.01em]">
        <Ban className="h-[1.125rem] w-[1.125rem] text-destructive" />
        Причины отказа
      </h2>
      <p className="mt-0.5 text-xs text-ink-3">
        Из этого списка менеджер выбирает причину, когда отправляет лид «В отказ». У причины с отметкой «нужен
        комментарий» без комментария отказ не сохранится.
      </p>

      <ul className="mt-3 flex flex-col">
        {reasons.map((r) => (
          <li key={r.id} className="flex min-h-[2.75rem] items-center gap-2 border-b py-1 last:border-b-0" data-reason-row={r.name}>
            {editing === r.id ? (
              <form
                className="flex flex-1 items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => safe(updateRefusalReason)(r.id, { name: draft }), () => setEditing(null));
                }}
              >
                <Input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} autoFocus aria-label="Название причины" className="h-8" />
                <Button type="submit" size="sm" disabled={pending} aria-label="Сохранить">
                  <Check className="h-4 w-4" />
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)} aria-label="Отмена">
                  <X className="h-4 w-4" />
                </Button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">{r.name}</span>
                <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={r.requireComment}
                    disabled={pending}
                    onChange={(e) => run(() => safe(updateRefusalReason)(r.id, { requireComment: e.target.checked }))}
                  />
                  нужен комментарий
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(r.id);
                    setDraft(r.name);
                  }}
                  className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-secondary hover:text-primary"
                  title="Переименовать"
                  aria-label={`Переименовать «${r.name}»`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={pending || reasons.length <= 1}
                  onClick={() => run(() => safe(deleteRefusalReason)(r.id))}
                  className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-destructive-soft hover:text-destructive disabled:opacity-40"
                  title={reasons.length <= 1 ? "Должна остаться хотя бы одна причина" : "Удалить"}
                  aria-label={`Удалить «${r.name}»`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => safe(createRefusalReason)({ name: newName, requireComment: newNeedComment }),
            () => {
              setNewName("");
              setNewNeedComment(false);
            },
          );
        }}
      >
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          maxLength={80}
          placeholder="Новая причина"
          aria-label="Новая причина"
          className="h-9 min-w-[14rem] flex-1"
        />
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" checked={newNeedComment} onChange={(e) => setNewNeedComment(e.target.checked)} />
          нужен комментарий
        </label>
        <Button type="submit" size="sm" disabled={pending || !newName.trim()}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Добавить
        </Button>
      </form>
      {error && <p className="mt-2 text-sm font-medium text-destructive">{error}</p>}
    </Card>
  );
}
