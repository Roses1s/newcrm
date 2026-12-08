"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { listRefusalReasons, refuseLead } from "@/actions/refusal";
import { safe } from "@/lib/safe-action";
import { cn } from "@/lib/utils";
import type { RefusalReasonDTO } from "@/lib/types";

const COMMENT_MAX = 1000;

/**
 * Окно «В отказ» (0.19.1; с 0.19.2 открывается из меню «⋯» на странице лида):
 * причина из списка (его ведёт Admin), комментарий — необязательный, у
 * причины «Другое» обязательный. После отказа лид без менеджера и этапа —
 * страница показывает карточку в отказе (только чтение).
 */
export function RefuseLeadDialog({
  leadId,
  company,
  open,
  onClose,
}: {
  leadId: string;
  company: string;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && <RefuseInner leadId={leadId} company={company} onClose={onClose} />}
    </Dialog>
  );
}

function RefuseInner({ leadId, company, onClose }: { leadId: string; company: string; onClose: () => void }) {
  const router = useRouter();
  const [reasons, setReasons] = useState<RefusalReasonDTO[] | null>(null);
  const [reasonId, setReasonId] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let alive = true;
    void safe(listRefusalReasons)().then((res) => {
      if (!alive) return;
      if (res.ok) setReasons(res.reasons);
      else setError(res.error ?? "Не удалось загрузить причины");
    });
    return () => {
      alive = false;
    };
  }, []);

  const reason = reasons?.find((r) => r.id === reasonId) ?? null;
  const needComment = !!reason?.requireComment;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!reason) return setError("Выберите причину отказа");
    if (needComment && !comment.trim()) return setError(`Причина «${reason.name}» — напишите комментарий`);
    startTransition(async () => {
      const res = await safe(refuseLead)(leadId, reason.id, comment);
      if (!res.ok) {
        setError(res.error ?? "Не удалось отправить в отказ");
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <DialogContent className="max-w-md" data-refuse-dialog>
      <DialogHeader>
        <DialogTitle>В отказ</DialogTitle>
        <DialogDescription>
          «{company}» останется без менеджера и этапа, уйдёт с доски и из «Звонков». Найти его можно в
          «Клиентах» (лента «Проигрыш») — любой менеджер сможет взять его себе.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-1" aria-label="Причина отказа">
          <legend className="mb-1.5 text-[0.8125rem] font-semibold">
            Причина <span className="text-destructive">*</span>
          </legend>
          {reasons === null && !error && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          {reasons?.map((r) => (
            <label
              key={r.id}
              data-reason={r.name}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-[0.8125rem] transition-colors hover:bg-surface-hover",
                reasonId === r.id && "border-destructive/50 bg-destructive-soft",
              )}
            >
              <input
                type="radio"
                name="reason"
                value={r.id}
                checked={reasonId === r.id}
                onChange={() => setReasonId(r.id)}
                className="accent-[hsl(var(--destructive))]"
              />
              <span className="flex-1">{r.name}</span>
              {r.requireComment && <span className="text-[0.6875rem] text-ink-3">нужен комментарий</span>}
            </label>
          ))}
        </fieldset>
        <label className="flex flex-col gap-1.5">
          <span className="text-[0.8125rem] font-semibold">
            Комментарий {needComment ? <span className="text-destructive">*</span> : <span className="font-normal text-ink-3">(необязательно)</span>}
          </span>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={COMMENT_MAX}
            rows={3}
            aria-label="Комментарий к отказу"
            placeholder={needComment ? "Опишите причину" : "Например: перезвонить весной"}
            className="min-h-[4.5rem] w-full resize-y rounded-lg border bg-card px-3 py-2 text-[0.8125rem] focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[0.1875rem] focus-visible:ring-primary/15"
          />
        </label>
        {error && <p className="text-sm font-medium text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" variant="destructive" disabled={pending || !reasons}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}В отказ
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
