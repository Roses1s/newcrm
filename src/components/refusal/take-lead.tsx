"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Hand, Loader2, UserPlus } from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
import { takeLead } from "@/actions/refusal";
import { safe } from "@/lib/safe-action";
import type { ManagerOption } from "@/lib/types";

const GRAD_BUTTON =
  "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full bg-grad px-4 text-[0.8125rem] font-semibold text-white shadow-accent transition-[filter,transform] hover:brightness-105 active:translate-y-px disabled:opacity-60";

/**
 * Лид в отказе (0.19.1): менеджер — «Взять себе»; Admin — выбирает
 * менеджера и «Назначить». После этого карточка открывается как обычно.
 */
export function TakeLeadActions({ leadId, isAdmin, managers }: { leadId: string; isAdmin: boolean; managers: ManagerOption[] }) {
  const router = useRouter();
  const [managerId, setManagerId] = useState(managers[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function take() {
    setError(null);
    startTransition(async () => {
      const res = await safe(takeLead)(leadId, isAdmin ? managerId : null);
      if (!res.ok) {
        setError(res.error ?? "Не удалось взять лид");
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end" data-take-lead>
      <div className="flex flex-wrap items-center gap-2">
        {isAdmin ? (
          <>
            <NativeSelect
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              aria-label="Кому назначить"
              className="h-9 w-auto min-w-[12rem] rounded-full"
            >
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </NativeSelect>
            <button type="button" onClick={take} disabled={pending || !managerId} className={GRAD_BUTTON} data-assign-lead>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" strokeWidth={2} />}
              Назначить
            </button>
          </>
        ) : (
          <button type="button" onClick={take} disabled={pending} className={GRAD_BUTTON} data-take-self>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Hand className="h-4 w-4" strokeWidth={2} />}
            Взять себе
          </button>
        )}
      </div>
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}
