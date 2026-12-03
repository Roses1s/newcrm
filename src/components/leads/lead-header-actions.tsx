"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { STAGES } from "@/lib/constants";
import { deleteLead, setLeadStage } from "@/actions/leads";
import { LeadFormDialog } from "@/components/kanban/lead-form-dialog";
import type { LeadDTO, LeadStage, ManagerOption } from "@/lib/types";

/** Действия на странице лида: этап, редактирование, удаление. */
export function LeadHeaderActions({
  lead,
  isAdmin,
  managers,
}: {
  lead: LeadDTO;
  isAdmin: boolean;
  /** Активные менеджеры — для переназначения (только Admin). */
  managers: ManagerOption[];
}) {
  const router = useRouter();
  const [stage, setStage] = useState<LeadStage>(lead.stage);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function changeStage(next: LeadStage) {
    const prev = stage;
    setStage(next);
    setError(null);
    startTransition(async () => {
      const res = await setLeadStage(lead.id, next);
      if (!res.ok) {
        setStage(prev);
        setError(res.error ?? "Не удалось сменить этап");
      } else {
        router.refresh();
      }
    });
  }

  function doDelete() {
    setError(null);
    startTransition(async () => {
      const res = await deleteLead(lead.id);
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
        <NativeSelect
          value={stage}
          onChange={(e) => changeStage(e.target.value as LeadStage)}
          disabled={pending}
          aria-label="Этап воронки"
          className="w-48"
        >
          {STAGES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
        <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
          <Pencil className="h-3.5 w-3.5" />
          Изменить
        </Button>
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

      <LeadFormDialog
        open={editOpen}
        mode="edit"
        lead={{ ...lead, stage }}
        isAdmin={isAdmin}
        managers={managers}
        onSaved={(saved) => {
          setEditOpen(false);
          setStage(saved.stage);
          router.refresh();
        }}
        onCancel={() => setEditOpen(false)}
      />
    </div>
  );
}
