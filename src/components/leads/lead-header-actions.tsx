"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PriorityStars } from "@/components/priority-stars";
import { stageDot } from "@/lib/constants";
import { deleteLead, setLeadPriority, setLeadStage } from "@/actions/leads";
import type { LeadDTO, StageDTO } from "@/lib/types";
import { safe } from "@/lib/safe-action";
import { cn } from "@/lib/utils";

/** Приоритет (звёзды) в шапке страницы лида. */
export function LeadPriorityControl({ leadId, priority }: { leadId: string; priority: number }) {
  const router = useRouter();
  const [value, setValue] = useState(priority);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => setValue(priority), [priority]);

  function change(next: number) {
    const prev = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const res = await safe(setLeadPriority)(leadId, next);
      if (!res.ok) {
        setValue(prev);
        setError(res.error ?? "Не удалось сохранить приоритет");
      } else {
        router.refresh();
      }
    });
  }

  return (
    <span className="inline-flex items-center gap-1.5" data-lead-priority>
      <PriorityStars value={value} onChange={change} size="md" disabled={pending} />
      {error && <span className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

/**
 * Полоса этапов (как в макете): все этапы воронки менеджера пилюлями,
 * текущий подсвечен. Клик по этапу переносит лида.
 */
export function LeadStageStrip({ lead, stages }: { lead: LeadDTO; stages: StageDTO[] }) {
  const router = useRouter();
  const [stageId, setStageId] = useState(lead.stage.id);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => setStageId(lead.stage.id), [lead.stage.id]);

  const known = stages.some((s) => s.id === stageId);
  const items = known ? stages : [{ id: lead.stage.id, name: lead.stage.name, color: lead.stage.color } as StageDTO, ...stages];

  function changeStage(next: string) {
    if (next === stageId || pending) return;
    const prev = stageId;
    setStageId(next);
    setError(null);
    startTransition(async () => {
      const res = await safe(setLeadStage)(lead.id, next);
      if (!res.ok) {
        setStageId(prev);
        setError(res.error ?? "Не удалось сменить этап");
      } else {
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="group"
        aria-label="Этап воронки"
        data-stage-strip
        className="flex items-center gap-[0.1875rem] overflow-x-auto rounded-full border bg-card p-1 shadow-xs"
      >
        {items.map((s, i) => {
          const active = s.id === stageId;
          const passed = items.findIndex((x) => x.id === stageId) > i;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => changeStage(s.id)}
              disabled={pending && !active}
              aria-pressed={active}
              title={active ? `Текущий этап: ${s.name}` : `Перенести на этап «${s.name}»`}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-[0.8125rem] text-xs font-semibold transition-colors disabled:cursor-wait",
                active
                  ? "bg-primary-soft text-primary-ink"
                  : passed
                    ? "text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                    : "text-ink-3 hover:bg-surface-hover hover:text-muted-foreground",
              )}
            >
              <span className={cn("h-[0.4375rem] w-[0.4375rem] shrink-0 rounded-full", stageDot(s.color))} aria-hidden />
              {s.name}
              {active && pending && <Loader2 className="h-3 w-3 animate-spin" />}
            </button>
          );
        })}
      </div>
      {error && <p className="px-2 text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}

/** Действия на странице лида: удаление. */
export function LeadHeaderActions({ lead }: { lead: LeadDTO }) {
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function doDelete() {
    setError(null);
    startTransition(async () => {
      const res = await safe(deleteLead)(lead.id);
      if (res.ok) {
        router.push("/leads");
        router.refresh();
      } else {
        setError(res.error ?? "Не удалось удалить лида");
        setConfirmDelete(false);
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
          <Trash2 className="h-3.5 w-3.5" />
          Удалить
        </Button>
      </div>

      {confirmDelete && lead.ordersCount > 0 && (
        <div className="flex items-center gap-2 rounded-xl bg-destructive-soft px-3 py-2 text-[0.8125rem] text-destructive">
          <span>
            У лида есть заявки ({lead.ordersCount}) — удалить его нельзя. Сначала удалите заявки.
          </span>
          <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
            Понятно
          </Button>
        </div>
      )}
      {confirmDelete && lead.ordersCount === 0 && (
        <div className="flex items-center gap-2 rounded-xl bg-destructive-soft px-3 py-2 text-[0.8125rem] text-destructive">
          <span>Удалить лида безвозвратно?</span>
          <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
            Отмена
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={pending}
            onClick={doDelete}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            Удалить
          </Button>
        </div>
      )}
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}
