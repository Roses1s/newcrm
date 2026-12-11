"use client";

// Шапка страницы заявки: копирование, статусы, действия «⋯», номер, дата создания.
// Часть страницы заявки (разбита в 0.19.9) — см. ./index.ts.

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SaveIndicator } from "@/components/leads/lead-header-actions";
import { ORDER_PAGER_TEXTS, RecordPager, type RecordPagerData } from "@/components/record-pager";
import { copyOrder, deleteOrder, setOrderCreatedAt, setOrderNumber, setOrderStatus } from "@/actions/orders";
import { ORDER_STATUSES } from "@/lib/constants";
import { safe } from "@/lib/safe-action";
import { trackSave } from "@/lib/save-state";
import { cn, dayKeyOf, formatDate, timeKeyOf, todayKey } from "@/lib/utils";
import type { OrderStatus } from "@/lib/types";

// ---------------------------------------------------------------------------
// Полоса статусов
// ---------------------------------------------------------------------------

/**
 * «Копировать заявку» (0.15.3) — слева от статусов, как «Создать заявку» у
 * этапов лида. Копия (все поля и точки, новый номер, статус «Новая», дата —
 * сегодня) сразу открывается своей страницей.
 */
export function OrderCopyButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function copy() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const res = await safe(copyOrder)(orderId);
      if (!res.ok || !("order" in res) || !res.order) {
        setError(("error" in res && res.error) || "Не удалось скопировать заявку");
        return;
      }
      router.push(`/orders/${res.order.number}`);
    });
  }

  return (
    <div className="flex shrink-0 flex-col gap-1">
      <button
        type="button"
        onClick={copy}
        disabled={pending}
        data-order-copy
        title="Создать копию этой заявки с новым номером"
        className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full bg-grad px-4 text-[0.8125rem] font-semibold text-white shadow-accent transition-[filter,transform] hover:brightness-105 active:translate-y-px disabled:cursor-wait disabled:opacity-80"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" strokeWidth={2} />}
        Копировать заявку
      </button>
      {error && <p className="px-2 text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}

/** Статусы заявки пилюлями (как этапы лида); клик — сменить статус. */
export function OrderStatusStrip({
  orderId,
  status,
  leading,
}: {
  orderId: string;
  status: OrderStatus;
  /** Слева от полосы (кнопка «Копировать заявку»). */
  leading?: React.ReactNode;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(status);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => setCurrent(status), [status]);

  function change(next: OrderStatus) {
    if (next === current || pending) return;
    const prev = current;
    setCurrent(next);
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(setOrderStatus)(orderId, next));
      if (!res.ok) {
        setCurrent(prev);
        setError(("error" in res && res.error) || "Не удалось сменить статус");
      } else {
        router.refresh();
      }
    });
  }

  const index = ORDER_STATUSES.findIndex((s) => s.value === current);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
      {leading}
      <div
        role="group"
        aria-label="Статус заявки"
        data-order-status-strip
        className="flex min-w-0 flex-1 items-center gap-[0.1875rem] overflow-x-auto rounded-full border bg-card p-1 shadow-xs"
      >
        {ORDER_STATUSES.map((s, i) => {
          const active = s.value === current;
          const passed = i < index;
          return (
            <button
              key={s.value}
              type="button"
              onClick={() => change(s.value)}
              disabled={pending && !active}
              aria-pressed={active}
              data-status={s.value}
              title={active ? `Текущий статус: ${s.label}` : `Сменить статус на «${s.label}»`}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-[0.8125rem] text-xs font-semibold transition-colors disabled:cursor-wait",
                active
                  ? s.badge
                  : passed
                    ? "text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                    : "text-ink-3 hover:bg-surface-hover hover:text-muted-foreground",
              )}
            >
              <span className="font-mono text-[0.6875rem] opacity-70">{i + 1}</span>
              {s.label}
              {active && pending && <Loader2 className="h-3 w-3 animate-spin" />}
            </button>
          );
        })}
      </div>
      </div>
      {error && <p className="px-2 text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Шапка: «Сохранено», меню «⋯» с удалением
// ---------------------------------------------------------------------------

export function OrderHeaderActions({
  orderId,
  number,
  afterDelete,
  pager = null,
}: {
  orderId: string;
  number: number;
  /** Куда перейти после удаления. */
  afterDelete: string;
  /** Соседние заявки «‹ N из M ›» (0.15.5). */
  pager?: RecordPagerData | null;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function doDelete() {
    setError(null);
    startTransition(async () => {
      const res = await safe(deleteOrder)(orderId);
      if (res.ok) {
        router.push(afterDelete);
        router.refresh();
      } else {
        setError(("error" in res && res.error) || "Не удалось удалить заявку");
        setConfirm(false);
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2" data-order-actions>
        {pending ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : <SaveIndicator />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Действия"
              title="Действия"
              data-order-menu
              className="grid h-9 w-9 place-items-center rounded-full border bg-card text-muted-foreground shadow-xs transition-colors hover:text-foreground data-[state=open]:border-primary/40 data-[state=open]:text-primary"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[11rem]">
            <DropdownMenuItem
              onSelect={() => setConfirm(true)}
              data-order-delete
              className="text-destructive focus:bg-destructive-soft focus:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Удалить заявку
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {pager && <RecordPager pager={pager} texts={ORDER_PAGER_TEXTS} data-order-pager />}
      </div>
      {confirm && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-destructive-soft px-3 py-2 text-[0.8125rem] text-destructive">
          <span>Удалить заявку №{number} вместе с её чаттером и файлами?</span>
          <Button variant="outline" size="sm" onClick={() => setConfirm(false)}>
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

// ---------------------------------------------------------------------------
// Номер заявки в шапке (0.14.1): клик — изменить
// ---------------------------------------------------------------------------

export function OrderNumberTitle({
  orderId,
  number,
  fromLead,
}: {
  orderId: string;
  number: number;
  fromLead: boolean;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(number);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(number));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  // Esc/Enter уже обработаны — blur (в т. ч. при скрытии поля) не сохраняет повторно.
  const skipBlur = useRef(false);

  useEffect(() => setCurrent(number), [number]);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  function cancel() {
    setEditing(false);
    setDraft(String(current));
    setError(null);
  }

  function commit() {
    const clean = draft.trim().replace(/^№\s*/, "");
    if (clean === String(current)) return cancel();
    if (!/^\d{1,9}$/.test(clean) || Number(clean) < 1) {
      setError("Номер — целое число от 1");
      return;
    }
    const next = Number(clean);
    startTransition(async () => {
      const res = await trackSave(() => safe(setOrderNumber)(orderId, next));
      if (!res.ok) {
        setError(("error" in res && res.error) || "Не удалось сменить номер");
        inputRef.current?.focus();
        return;
      }
      setCurrent(next);
      setEditing(false);
      setError(null);
      // Адрес страницы — по номеру.
      router.replace(`/orders/${next}${fromLead ? "?from=lead" : ""}`);
    });
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setDraft(String(current));
          setEditing(true);
        }}
        title="Изменить номер заявки"
        data-order-number
        className="rounded-lg px-1 font-mono transition-colors hover:bg-surface-hover hover:text-primary"
      >
        №{current}
      </button>
    );
  }
  return (
    <span className="relative inline-flex flex-col align-top">
      <span className="inline-flex items-center gap-1">
        <span className="font-mono text-ink-3">№</span>
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => {
            skipBlur.current = false;
            setDraft(e.target.value);
            setError(null);
          }}
          onFocus={() => {
            skipBlur.current = false;
          }}
          onBlur={() => {
            if (skipBlur.current) {
              skipBlur.current = false;
              return;
            }
            if (!pending && !error) commit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              skipBlur.current = true;
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              skipBlur.current = true;
              cancel();
            }
          }}
          inputMode="numeric"
          maxLength={10}
          aria-label="Номер заявки"
          aria-invalid={!!error || undefined}
          disabled={pending}
          className={cn(
            "h-9 w-[8.5rem] rounded-lg border bg-card px-2 font-mono text-xl font-bold focus:border-primary focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none",
            error && "border-destructive/60",
          )}
        />
        {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </span>
      {error && <span className="mt-1 text-xs font-medium tracking-normal text-destructive">{error}</span>}
    </span>
  );
}

/**
 * «Создана 03 дек. 2026 г., 14:05» в шапке заявки (0.15.1; время — 0.19.14):
 * клик открывает выбор дня и времени (время CRM — Челябинск). Enter или уход
 * фокуса из обоих полей — сохранить, Esc — отменить. Не позже текущего
 * момента; сменили только день — время суток остаётся прежним.
 */
export function OrderCreatedDate({ orderId, createdAt }: { orderId: string; createdAt: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState(createdAt);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => dayKeyOf(createdAt));
  const [draftTime, setDraftTime] = useState(() => timeKeyOf(createdAt));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const skipBlur = useRef(false);

  useEffect(() => setCurrent(createdAt), [createdAt]);
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  function cancel() {
    setEditing(false);
    setDraft(dayKeyOf(current));
    setDraftTime(timeKeyOf(current));
    setError(null);
  }

  function commit() {
    if (!draft) {
      setError("Укажите дату создания");
      return;
    }
    if (!draftTime) {
      setError("Укажите время заявки");
      return;
    }
    const timeChanged = draftTime !== timeKeyOf(current);
    if (draft === dayKeyOf(current) && !timeChanged) return cancel();
    if (draft > todayKey()) {
      setError("Дата создания не может быть позже сегодняшней");
      return;
    }
    if (timeChanged && `${draft} ${draftTime}` > `${todayKey()} ${timeKeyOf(new Date())}`) {
      setError("Дата и время заявки не могут быть позже текущего момента");
      return;
    }
    startTransition(async () => {
      // Сменили только день — время не передаём: время суток останется прежним.
      const res = await trackSave(() => safe(setOrderCreatedAt)(orderId, draft, timeChanged ? draftTime : null));
      if (!res.ok) {
        setError(("error" in res && res.error) || "Не удалось сменить дату");
        inputRef.current?.focus();
        return;
      }
      setCurrent(res.order.createdAt);
      setEditing(false);
      setError(null);
      router.refresh();
    });
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setDraft(dayKeyOf(current));
          setDraftTime(timeKeyOf(current));
          skipBlur.current = false;
          setEditing(true);
        }}
        title="Изменить дату и время заявки"
        data-order-created
        className="-mx-1 rounded-md px-1 transition-colors hover:bg-surface-hover hover:text-primary"
        suppressHydrationWarning
      >
        Создана {formatDate(current)}
      </button>
    );
  }
  const inputCls = cn(
    "h-7 rounded-md border bg-card px-1.5 font-mono text-xs text-foreground focus:border-primary focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none",
    error && "border-destructive/60",
  );
  return (
    <span
      className="inline-flex flex-wrap items-center gap-1.5"
      data-order-created-edit
      // Сохранение — когда фокус ушёл из обоих полей (переход день → время не сохраняет).
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        if (skipBlur.current) {
          skipBlur.current = false;
          return;
        }
        if (!pending && !error) commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          skipBlur.current = true;
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          skipBlur.current = true;
          cancel();
        }
      }}
    >
      <span>Создана</span>
      <input
        ref={inputRef}
        type="date"
        value={draft}
        max={todayKey()}
        onChange={(e) => {
          skipBlur.current = false;
          setDraft(e.target.value);
          setError(null);
        }}
        aria-label="Дата создания заявки"
        aria-invalid={!!error || undefined}
        disabled={pending}
        className={inputCls}
      />
      <input
        type="time"
        value={draftTime}
        onChange={(e) => {
          skipBlur.current = false;
          setDraftTime(e.target.value);
          setError(null);
        }}
        aria-label="Время заявки"
        aria-invalid={!!error || undefined}
        disabled={pending}
        className={inputCls}
      />
      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      {error && <span className="font-medium text-destructive">{error}</span>}
    </span>
  );
}
