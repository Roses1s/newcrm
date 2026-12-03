"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { PriorityStars } from "@/components/priority-stars";
import { stageDot } from "@/lib/constants";
import { deleteLead, setLeadPriority, setLeadStage } from "@/actions/leads";
import type { LeadDTO, StageDTO } from "@/lib/types";
import { safe } from "@/lib/safe-action";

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

/** Действия на странице лида: этап, удаление. */
export function LeadHeaderActions({ lead, stages }: { lead: LeadDTO; stages: StageDTO[] }) {
  const router = useRouter();
  const [stageId, setStageId] = useState(lead.stage.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => setStageId(lead.stage.id), [lead.stage.id]);

  const current = stages.find((s) => s.id === stageId);

  function changeStage(next: string) {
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
        <span className={`h-2.5 w-2.5 rounded-full ${stageDot(current?.color)}`} aria-hidden />
        <NativeSelect
          value={stageId}
          onChange={(e) => changeStage(e.target.value)}
          disabled={pending}
          aria-label="Этап воронки"
          className="w-52"
        >
          {!current && <option value={stageId}>{lead.stage.name}</option>}
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={() => setConfirmDelete(true)}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Удалить
        </Button>
        {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {confirmDelete && lead.ordersCount > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <span>
            У лида есть заявки ({lead.ordersCount}) — удалить его нельзя. Сначала удалите заявки.
          </span>
          <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
            Понятно
          </Button>
        </div>
      )}
      {confirmDelete && lead.ordersCount === 0 && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <span>Удалить лида безвозвратно?</span>
          <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
            Отмена
          </Button>
          <Button variant="destructive" size="sm" disabled={pending} onClick={doDelete}>
            Удалить
          </Button>
        </div>
      )}
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}
