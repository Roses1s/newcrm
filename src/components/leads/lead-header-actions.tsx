"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, Loader2, Mail, MoreHorizontal, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PriorityStars } from "@/components/priority-stars";
import { stageDot } from "@/lib/constants";
import { deleteLead, setLeadPriority, setLeadStage } from "@/actions/leads";
import type { LeadDTO, StageDTO } from "@/lib/types";
import { safe } from "@/lib/safe-action";
import { CREATE_ORDER_EVENT, trackSave, useSaveState } from "@/lib/save-state";
import { cn } from "@/lib/utils";

/** Соседние лиды по доске (кнопки «‹ 3 из 10 ›»). */
export interface LeadPager {
  index: number;
  total: number;
  prev: { href: string; company: string } | null;
  next: { href: string; company: string } | null;
}

/** Приоритет (звёзды) в шапке страницы лида. */
export function LeadPriorityControl({ leadId, priority }: { leadId: string; priority: number }) {
  const router = useRouter();
  const [value, setValue] = useState(priority);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => setValue(priority), [priority]);

  function change(next: number) {
    if (next === value) return;
    const prev = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(setLeadPriority)(leadId, next));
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
 * Не влезают (0.15.2) — полосы прокрутки нет, слева и/или справа кнопка «…»
 * со списком скрытых с этой стороны этапов; колесо мыши листает полосу вбок,
 * текущий этап всегда прокручен в зону видимости.
 */
export function LeadStageStrip({ lead, stages }: { lead: LeadDTO; stages: StageDTO[] }) {
  const router = useRouter();
  const [stageId, setStageId] = useState(lead.stage.id);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const scroller = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<HiddenStages>(NO_HIDDEN);
  const firstScroll = useRef(true);

  useEffect(() => setStageId(lead.stage.id), [lead.stage.id]);

  const known = stages.some((s) => s.id === stageId);
  const items = known ? stages : [{ id: lead.stage.id, name: lead.stage.name, color: lead.stage.color } as StageDTO, ...stages];
  const itemsKey = items.map((s) => `${s.id}:${s.name}`).join("|");

  /** Какие этапы видны не целиком — слева и справа. */
  const measure = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const b = box.getBoundingClientRect();
    const left: string[] = [];
    const right: string[] = [];
    box.querySelectorAll<HTMLElement>("[data-stage-id]").forEach((el) => {
      const r = el.getBoundingClientRect();
      const id = el.dataset.stageId ?? "";
      if (r.left < b.left - 1) left.push(id);
      else if (r.right > b.right + 1) right.push(id);
    });
    setHidden((prev) =>
      prev.left.join() === left.join() && prev.right.join() === right.join() ? prev : { left, right },
    );
  }, []);

  /** Прокрутить полосу так, чтобы этап был виден целиком. */
  const reveal = useCallback((id: string, behavior: ScrollBehavior) => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`[data-stage-id="${CSS.escape(id)}"]`);
    if (!box || !el) return;
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const pad = 8;
    if (r.left < b.left) box.scrollBy({ left: r.left - b.left - pad, behavior });
    else if (r.right > b.right) box.scrollBy({ left: r.right - b.right + pad, behavior });
  }, []);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      // Вертикальное колесо — прокрутка полосы вбок, пока есть куда.
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = box.scrollWidth - box.clientWidth;
      if (max <= 0) return;
      if ((e.deltaY < 0 && box.scrollLeft <= 0) || (e.deltaY > 0 && box.scrollLeft >= max - 1)) return;
      e.preventDefault();
      box.scrollLeft += e.deltaY;
    };
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    box.addEventListener("scroll", measure, { passive: true });
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      box.removeEventListener("scroll", measure);
      box.removeEventListener("wheel", onWheel);
    };
  }, [measure]);

  // Этапы изменились или поменяли ширину (например, догрузился шрифт) —
  // пересчитать скрытые.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    measure();
    const ro = new ResizeObserver(measure);
    box.querySelectorAll("[data-stage-id]").forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [itemsKey, measure]);

  // Текущий этап — в зоне видимости (при открытии — сразу, потом — плавно).
  useEffect(() => {
    reveal(stageId, firstScroll.current ? "auto" : "smooth");
    firstScroll.current = false;
  }, [stageId, itemsKey, reveal]);

  function changeStage(next: string) {
    if (next === stageId || pending) return;
    const prev = stageId;
    setStageId(next);
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(setLeadStage)(lead.id, next));
      if (!res.ok) {
        setStageId(prev);
        setError(res.error ?? "Не удалось сменить этап");
      } else {
        router.refresh();
      }
    });
  }

  function pick(id: string) {
    changeStage(id);
    reveal(id, "smooth");
  }

  const menuProps = { items, stageId, pending, onPick: pick };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
      <button
        type="button"
        onClick={() => window.dispatchEvent(new CustomEvent(CREATE_ORDER_EVENT))}
        data-create-order
        className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full bg-grad px-4 text-[0.8125rem] font-semibold text-white shadow-accent transition-[filter,transform] hover:brightness-105 active:translate-y-px"
      >
        <Truck className="h-4 w-4" strokeWidth={2} />
        Создать заявку
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-[0.1875rem] rounded-full border bg-card p-1 shadow-xs">
        {hidden.left.length > 0 && <StageOverflowMenu {...menuProps} side="left" ids={hidden.left} />}
        <div
          ref={scroller}
          role="group"
          aria-label="Этап воронки"
          data-stage-strip
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-[0.1875rem] overflow-x-auto"
        >
          {items.map((s, i) => {
            const active = s.id === stageId;
            const passed = items.findIndex((x) => x.id === stageId) > i;
            return (
              <button
                key={s.id}
                data-stage-id={s.id}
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
        {hidden.right.length > 0 && <StageOverflowMenu {...menuProps} side="right" ids={hidden.right} />}
      </div>
      </div>
      {error && <p className="px-2 text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}

type HiddenStages = { left: string[]; right: string[] };
const NO_HIDDEN: HiddenStages = { left: [], right: [] };

/** «…» у края полосы этапов: список этапов, скрытых с этой стороны. */
function StageOverflowMenu({
  side,
  ids,
  items,
  stageId,
  pending,
  onPick,
}: {
  side: "left" | "right";
  ids: string[];
  items: StageDTO[];
  stageId: string;
  pending: boolean;
  onPick: (id: string) => void;
}) {
  const list = items.filter((s) => ids.includes(s.id));
  const where = side === "left" ? "слева" : "справа";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-stage-more={side}
          aria-label={`Ещё этапы ${where}: ${list.length}`}
          title={`Ещё этапы ${where}`}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-surface-hover hover:text-foreground data-[state=open]:bg-surface-hover data-[state=open]:text-foreground"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={side === "left" ? "start" : "end"} className="max-h-[20rem] min-w-[12rem] overflow-y-auto">
        {list.map((s) => {
          const active = s.id === stageId;
          return (
            <DropdownMenuItem
              key={s.id}
              onSelect={() => onPick(s.id)}
              disabled={pending && !active}
              data-stage-more-item={s.id}
              className={cn("gap-2 text-[0.8125rem]", active && "font-semibold text-primary-ink")}
            >
              <span className={cn("h-[0.4375rem] w-[0.4375rem] shrink-0 rounded-full", stageDot(s.color))} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              {active && <Check className="h-3.5 w-3.5 shrink-0" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * «Сохранение…» / «✓ Сохранено» — появляется только когда что-то реально
 * сохраняется и через пару секунд исчезает (0.14.2).
 */
export function SaveIndicator() {
  const state = useSaveState();
  if (state === "idle") return null;
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[0.71875rem] font-medium text-ink-3" data-save-state="saving">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Сохранение…
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="whitespace-nowrap text-[0.71875rem] font-medium text-destructive" data-save-state="error">
        Не сохранено
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap text-[0.71875rem] font-medium text-money transition-opacity duration-300 animate-in fade-in-0",
        state === "fading" && "opacity-0",
      )}
      data-save-state={state}
      role="status"
    >
      <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
      Сохранено
    </span>
  );
}

function PagerButton({
  to,
  dir,
}: {
  to: { href: string; company: string } | null;
  dir: "prev" | "next";
}) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  const cls =
    "grid h-9 w-9 place-items-center rounded-full border bg-card text-muted-foreground shadow-xs transition-colors";
  if (!to) {
    return (
      <span className={cn(cls, "opacity-40")} aria-disabled title={dir === "prev" ? "Это первый лид" : "Это последний лид"}>
        <Icon className="h-4 w-4" />
      </span>
    );
  }
  const label = `${dir === "prev" ? "Предыдущий" : "Следующий"} лид: ${to.company}`;
  return (
    <Link href={to.href} className={cn(cls, "hover:border-primary/40 hover:text-primary")} title={label} aria-label={label} data-pager={dir}>
      <Icon className="h-4 w-4" />
    </Link>
  );
}

/**
 * Действия в шапке страницы лида (справа налево): соседние лиды «‹ 3 из 10 ›»,
 * меню «⋯» (удаление), «Письмо», состояние сохранения.
 */

/** Новое письмо в Яндекс Почте с адресом клиента в поле «Кому». */
export function yandexComposeUrl(email: string): string {
  return `https://mail.yandex.ru/compose?to=${encodeURIComponent(email)}`;
}

const MAIL_BUTTON =
  "inline-flex h-9 items-center gap-2 rounded-full bg-info-soft px-4 text-[0.8125rem] font-semibold text-info transition-[filter]";
export function LeadHeaderActions({ lead, pager }: { lead: LeadDTO; pager: LeadPager | null }) {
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
      <div className="flex flex-wrap items-center gap-2" data-lead-actions>
        {pending ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : <SaveIndicator />}
        {/* «Письмо» (0.12.3): открывает Яндекс Почту; без e-mail — неактивна. */}
        {lead.email ? (
          <a
            href={yandexComposeUrl(lead.email)}
            target="_blank"
            rel="noopener noreferrer"
            data-mail
            title={`Написать на ${lead.email} (Яндекс Почта)`}
            className={cn(MAIL_BUTTON, "hover:brightness-95 dark:hover:brightness-125")}
          >
            <Mail className="h-4 w-4" strokeWidth={2} />
            Письмо
          </a>
        ) : (
          <button
            type="button"
            disabled
            data-mail
            title="Укажите E-mail клиента"
            aria-label="Письмо — укажите E-mail клиента"
            className={cn(MAIL_BUTTON, "cursor-not-allowed opacity-50")}
          >
            <Mail className="h-4 w-4" strokeWidth={2} />
            Письмо
          </button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Действия"
              title="Действия"
              data-lead-menu
              className="grid h-9 w-9 place-items-center rounded-full border bg-card text-muted-foreground shadow-xs transition-colors hover:text-foreground data-[state=open]:border-primary/40 data-[state=open]:text-primary"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[11rem]">
            <DropdownMenuItem
              onSelect={() => setConfirmDelete(true)}
              data-lead-delete
              className="text-destructive focus:bg-destructive-soft focus:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Удалить лида
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {pager && (
          <div className="flex items-center gap-1.5" role="group" aria-label="Соседние лиды" data-lead-pager>
            <PagerButton to={pager.prev} dir="prev" />
            <span className="whitespace-nowrap font-mono text-[0.71875rem] tabular-nums text-muted-foreground">
              {pager.index + 1} из {pager.total}
            </span>
            <PagerButton to={pager.next} dir="next" />
          </div>
        )}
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
