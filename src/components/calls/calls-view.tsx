"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PhoneCall, X } from "lucide-react";
import { updateLead } from "@/actions/leads";
import { safe } from "@/lib/safe-action";
import { stageDot } from "@/lib/constants";
import { CALL_GROUPS, CALL_SHIFTS, addDays, callGroup, daysWord, overdueDays, type CallGroup } from "@/lib/calls";
import { cn, formatDay } from "@/lib/utils";
import { useBoardSearch } from "@/components/board-search";
import { CompanyLogo } from "@/components/leads/company-logo";
import { PriorityStars } from "@/components/priority-stars";
import { Button } from "@/components/ui/button";
import type { CallRow } from "@/lib/types";

function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е");
}

/** Заголовки групп: просроченные — красным, сегодня — жёлтым (как дата на карточке лида). */
const GROUP_TONE: Record<CallGroup, string> = {
  overdue: "bg-destructive-soft text-destructive",
  today: "bg-warn-soft text-warn",
  tomorrow: "bg-surface-2 text-muted-foreground",
  week: "bg-surface-2 text-muted-foreground",
  later: "bg-surface-2 text-muted-foreground",
};

/**
 * Список «Звонки» (0.17.0): группы по дате, поиск из шапки, быстрый перенос
 * («Завтра», «+3 дня», «+неделя», выбор даты) и «Снять». Изменение даты —
 * тот же `updateLead`, что и на странице лида (те же права и история).
 */
export function CallsView({
  initialCalls,
  today,
  showManager,
}: {
  initialCalls: CallRow[];
  /** Сегодня «YYYY-MM-DD» по времени CRM — с сервера (одинаково при гидратации). */
  today: string;
  showManager: boolean;
}) {
  const router = useRouter();
  const { query } = useBoardSearch();
  const [rows, setRows] = useState(initialCalls);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Свежие данные с сервера (после router.refresh) заменяют локальные.
  useEffect(() => setRows(initialCalls), [initialCalls]);

  const filtered = useMemo(() => {
    const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
    if (!words.length) return rows;
    return rows.filter((r) => {
      const hay = normalize(
        [r.company, r.contactName ?? "", r.phone, r.stage.name, showManager ? r.manager.name : ""].join(" "),
      );
      return words.every((w) => hay.includes(w));
    });
  }, [rows, query, showManager]);

  const groups = useMemo(() => {
    const map = new Map<CallGroup, CallRow[]>();
    for (const r of filtered) {
      const g = callGroup(r.nextCallDate, today);
      map.set(g, [...(map.get(g) ?? []), r]);
    }
    return CALL_GROUPS.map((g) => ({ ...g, rows: map.get(g.key) ?? [] })).filter((g) => g.rows.length > 0);
  }, [filtered, today]);

  async function setDate(row: CallRow, day: string | null) {
    if (day === row.nextCallDate || busyId) return;
    setBusyId(row.id);
    setError(null);
    const res = await safe(updateLead)({ id: row.id, nextCallDate: day });
    setBusyId(null);
    if (!res.ok) {
      setError(`«${row.company}»: ${res.error ?? "не удалось сохранить"}`);
      return;
    }
    setRows((prev) =>
      day
        ? prev
            .map((r) => (r.id === row.id ? { ...r, nextCallDate: day } : r))
            .sort((a, b) => a.nextCallDate.localeCompare(b.nextCallDate) || b.priority - a.priority)
        : prev.filter((r) => r.id !== row.id),
    );
    // Счётчик в меню считается на сервере — обновляем страницу целиком.
    startTransition(() => router.refresh());
  }

  if (rows.length === 0) {
    return (
      <div data-calls-empty className="rounded-[0.875rem] border bg-card px-6 py-12 text-center text-sm text-muted-foreground shadow-sm">
        <PhoneCall className="mx-auto mb-3 h-6 w-6 text-ink-3" />
        Запланированных звонков нет. Дату следующего звонка можно указать на странице лида.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div role="alert" className="rounded-[0.75rem] bg-destructive-soft px-4 py-2.5 text-sm text-destructive">
          {error}
        </div>
      )}
      {groups.length === 0 && (
        <div className="rounded-[0.875rem] border bg-card px-6 py-8 text-center text-sm text-muted-foreground">
          Ничего не найдено
        </div>
      )}
      {groups.map((g) => (
        <section key={g.key} data-call-group={g.key} className="overflow-hidden rounded-[0.875rem] border bg-card shadow-sm">
          <h2 className="flex items-center gap-2 border-b px-3.5 py-2.5 text-[0.8125rem] font-semibold">
            <span className={cn("rounded-full px-2.5 py-0.5", GROUP_TONE[g.key])}>{g.label}</span>
            <span className="font-mono text-xs text-ink-3" data-call-group-count>
              {g.rows.length}
            </span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-[0.8125rem] tabular-nums">
              <tbody>
                {g.rows.map((r) => {
                  const late = overdueDays(r.nextCallDate, today);
                  const busy = busyId === r.id;
                  return (
                    <tr key={r.id} data-call-row={r.id} className={cn("border-b last:border-0", busy && "opacity-60")}>
                      <td className="w-[30%] max-w-[18rem] px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <CompanyLogo url={r.logoUrl} className="h-6 w-6" />
                          <Link href={`/leads/${r.id}`} className="truncate font-medium hover:text-primary hover:underline">
                            {r.company}
                          </Link>
                          {r.priority > 0 && <PriorityStars value={r.priority} className="shrink-0" />}
                        </div>
                        {r.contactName && <div className="truncate text-xs text-muted-foreground">{r.contactName}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="hover:text-primary hover:underline">
                          {r.phone}
                        </a>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-xs">
                          <span className={`h-2 w-2 rounded-full ${stageDot(r.stage.color)}`} />
                          {r.stage.name}
                        </span>
                      </td>
                      {showManager && (
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-muted-foreground" data-call-manager>
                          {r.manager.name}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-3.5 py-2.5" data-call-date>
                        <span className={cn("font-medium", late > 0 && "text-destructive")}>{formatDay(r.nextCallDate)}</span>
                        {late > 0 && <div className="text-xs text-destructive">просрочен на {daysWord(late)}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {CALL_SHIFTS.map((s) => (
                            <Button
                              key={s.days}
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              title={s.title}
                              data-call-shift={s.days}
                              onClick={() => setDate(r, addDays(today, s.days))}
                            >
                              {s.label}
                            </Button>
                          ))}
                          <input
                            type="date"
                            aria-label="Дата следующего звонка"
                            title="Выбрать дату звонка"
                            value={r.nextCallDate}
                            disabled={busy}
                            onChange={(e) => {
                              // Пока год набирается с клавиатуры («0002», «0020»…), не сохраняем.
                              const v = e.target.value;
                              if (/^(20\d\d|2100)-\d\d-\d\d$/.test(v)) setDate(r, v);
                            }}
                            className="h-8 rounded-full border bg-card px-2.5 text-[0.78125rem] text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-[0.1875rem] focus-visible:ring-ring/30"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            title="Звонок больше не нужен — убрать дату"
                            data-call-clear
                            onClick={() => setDate(r, null)}
                          >
                            <X />
                            Снять
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
