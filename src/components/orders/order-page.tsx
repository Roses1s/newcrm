"use client";

// Страница заявки (0.13): полоса статусов, карточки с полями (редактируются
// сразу, как на странице лида), действия в шапке.
// Чаттер — LeadChatter с orderId. Маршрут (0.15.0) — точки загрузки и
// выгрузки: город, улица, ответственный; «+ Добавить город» — ещё точка.

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Copy, Loader2, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SaveIndicator } from "@/components/leads/lead-header-actions";
import { ORDER_PAGER_TEXTS, RecordPager, type RecordPagerData } from "@/components/record-pager";
import {
  addOrderStop,
  copyOrder,
  deleteOrder,
  deleteOrderStop,
  setOrderCreatedAt,
  setOrderNumber,
  setOrderStatus,
  updateOrder,
  updateOrderStop,
} from "@/actions/orders";
import { MAX_STOPS_PER_KIND, STOP_LABELS, STOP_LIMITS } from "@/lib/order-stops";
import { ORDER_STATUSES, VAT_RATES, VEHICLE_TYPES } from "@/lib/constants";
import { orderMargin, withoutVat } from "@/lib/order-money";
import { TagChip } from "@/components/tag-chip";
import { parseNumberInput } from "@/lib/order-filters";
import { safe } from "@/lib/safe-action";
import { trackSave } from "@/lib/save-state";
import { cn, dayKeyOf, formatDate, formatMoney, todayKey } from "@/lib/utils";
import { CarrierSuggest } from "@/components/carriers/carrier-suggest";
import { CitySuggest, NotInDirectory } from "@/components/cities/city-suggest";
import type { CarrierOption, CompanySuggestion, OrderDTO, OrderPatch, OrderStatus, OrderStopDTO, OrderStopKind, VatRate } from "@/lib/types";

/** Поля заявки, редактируемые на странице (текстом). Точки маршрута — отдельно. */
type Field = Exclude<keyof OrderPatch, "clientVat" | "carrierVat" | "hasTrailer">;
type StopKey = "city" | "street" | "contact";
type VatField = "clientVat" | "carrierVat";

const NUMBER_FIELDS: Field[] = ["weightTons", "volumeM3", "clientRate", "carrierRate"];
const DATE_FIELDS: Field[] = ["loadingDate", "unloadingDate"];

/** Значение поля для показа в поле ввода. */
function shown(o: OrderDTO, field: Field): string {
  const v = o[field];
  if (v == null || typeof v === "boolean") return "";
  return typeof v === "number" ? String(v).replace(".", ",") : v;
}

const INPUT =
  "h-[2.125rem] w-full min-w-0 rounded-lg border border-transparent bg-transparent px-2 text-[0.8125rem] font-semibold text-foreground transition-[background-color,border-color,box-shadow] placeholder:font-normal placeholder:text-ink-4 hover:border-border hover:bg-surface-2 focus:border-primary focus:bg-card focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none";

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
 * «Создана 03 дек. 2026 г., 14:05» в шапке заявки (0.15.1): клик открывает
 * выбор даты; Enter или выход из поля — сохранить, Esc — отменить. Дата не
 * позже сегодняшней, время суток остаётся прежним.
 */
export function OrderCreatedDate({ orderId, createdAt }: { orderId: string; createdAt: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState(createdAt);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => dayKeyOf(createdAt));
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
    setError(null);
  }

  function commit() {
    if (!draft) {
      setError("Укажите дату создания");
      return;
    }
    if (draft === dayKeyOf(current)) return cancel();
    if (draft > todayKey()) {
      setError("Дата создания не может быть позже сегодняшней");
      return;
    }
    startTransition(async () => {
      const res = await trackSave(() => safe(setOrderCreatedAt)(orderId, draft));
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
          setEditing(true);
        }}
        title="Изменить дату создания"
        data-order-created
        className="-mx-1 rounded-md px-1 transition-colors hover:bg-surface-hover hover:text-primary"
        suppressHydrationWarning
      >
        Создана {formatDate(current)}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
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
        aria-label="Дата создания заявки"
        aria-invalid={!!error || undefined}
        disabled={pending}
        className={cn(
          "h-7 rounded-md border bg-card px-1.5 font-mono text-xs text-foreground focus:border-primary focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none",
          error && "border-destructive/60",
        )}
      />
      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      {error && <span className="font-medium text-destructive">{error}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Карточки с полями
// ---------------------------------------------------------------------------

export function OrderInfoCards({ order }: { order: OrderDTO }) {
  const router = useRouter();
  const [saved, setSaved] = useState(order);
  const [error, setError] = useState<FieldError>(null);
  const [pending, startTransition] = useTransition();

  // Данные страницы обновились (router.refresh) — подтягиваем.
  useEffect(() => setSaved(order), [order]);

  function save(field: Field, raw: string) {
    const isNum = NUMBER_FIELDS.includes(field);
    const isDate = DATE_FIELDS.includes(field);
    const value = isDate ? raw : raw.trim();
    if (value === shown(saved, field)) {
      if (error?.field === field) setError(null);
      return;
    }
    // На сервер уходит только это поле (0.14.5) — остальные не перетираются.
    if (isNum) {
      const n = parseNumberInput(value);
      if (n !== null && (Number.isNaN(n) || n < 0)) {
        setError({ field, text: "Укажите неотрицательное число" });
        return;
      }
      submit(field, { [field]: n });
    } else {
      submit(field, { [field]: value || null });
    }
  }

  function saveVat(field: VatField, value: VatRate) {
    if (saved[field] === value) return;
    const prev = saved;
    setSaved({ ...saved, [field]: value }); // сразу пересчитываем «без налога»
    submit(field, { [field]: value }, prev);
  }

  function saveTrailer(has: boolean) {
    if (saved.hasTrailer === has) return;
    const prev = saved;
    // Номер прицепа не трогаем (0.14.3): без отметки он просто скрыт.
    setSaved({ ...saved, hasTrailer: has });
    submit("hasTrailer", { hasTrailer: has }, prev);
  }

  /** Выбор из справочника перевозчиков (0.17.2): четыре поля одним сохранением. */
  function pickCarrier(c: CarrierOption) {
    const patch = { carrierName: c.name, carrierInn: c.inn, carrierContact: c.contact, carrierEmail: c.email };
    if (CARRIER_PICK_FIELDS.every((f) => (saved[f] ?? null) === patch[f])) return;
    const prev = saved;
    setSaved({ ...saved, ...patch }); // поля сразу показывают выбранное
    submit("carrierName", patch, prev);
  }

  /** Компания из DaData (0.18.3): название и ИНН одним сохранением; контакт и e-mail не трогаем. */
  function pickCompany(c: CompanySuggestion) {
    if (saved.carrierName === c.name && saved.carrierInn === c.inn) return;
    const prev = saved;
    const patch = { carrierName: c.name, carrierInn: c.inn };
    setSaved({ ...saved, ...patch });
    submit("carrierName", patch, prev);
  }

  function submit(field: ErrorKey, patch: OrderPatch, rollback?: OrderDTO) {
    run(field, () => updateOrder(saved.id, patch), rollback);
  }

  /** Вызов действия заявки: ответ — свежая заявка; ошибка — у поля `field`. */
  function run(
    field: ErrorKey,
    call: () => Promise<Awaited<ReturnType<typeof updateOrder>>>,
    rollback?: OrderDTO,
    onDone?: (order: OrderDTO) => void,
  ) {
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(call)());
      if (!res.ok || !("order" in res) || !res.order) {
        if (rollback) setSaved(rollback);
        setError({ field, text: ("error" in res && res.error) || "Не удалось сохранить" });
        return;
      }
      setSaved(res.order);
      onDone?.(res.order);
      router.refresh();
    });
  }

  // ---- Точки маршрута (0.15.0) ----
  const [focusStop, setFocusStop] = useState<string | null>(null);

  /**
   * Правка поля точки. Город, выбранный из подсказок, приходит с `cityId`
   * (0.18.0); введённый вручную — без него (сервер сам свяжет со
   * справочником, если название однозначное).
   */
  function saveStop(stop: OrderStopDTO, key: StopKey, raw: string, cityId?: string) {
    const value = raw.trim();
    const errKey: ErrorKey = `stop:${stop.id}:${key}`;
    if (value === (stop[key] ?? "") && (cityId === undefined || cityId === stop.cityId)) {
      if (error?.field === errKey) setError(null);
      return;
    }
    const patch = key === "city" && cityId !== undefined ? { city: value || null, cityId } : { [key]: value || null };
    run(errKey, () => updateOrderStop(stop.id, patch));
  }

  function addStop(kind: OrderStopKind) {
    const before = new Set(stopsOf(saved, kind).map((x) => x.id));
    run(`add:${kind}`, () => addOrderStop(saved.id, kind), undefined, (o) => {
      // Новая точка — сразу фокус в поле города.
      setFocusStop(stopsOf(o, kind).find((x) => !before.has(x.id))?.id ?? null);
    });
  }

  function removeStop(stop: OrderStopDTO) {
    run(`stop:${stop.id}:city`, () => deleteOrderStop(stop.id));
  }

  // ---- Дата заявки (0.15.2): та же дата создания, что и в шапке ----
  // «Сегодня» — только в браузере (сервер может быть уже в других сутках).
  const [today, setToday] = useState<string | undefined>(undefined);
  useEffect(() => setToday(todayKey()), []);

  function saveCreatedAt(day: string) {
    if (day === dayKeyOf(saved.createdAt)) {
      if (error?.field === "createdAt") setError(null);
      return;
    }
    if (!day) {
      setError({ field: "createdAt", text: "Укажите дату создания" });
      return;
    }
    run("createdAt", () => setOrderCreatedAt(saved.id, day));
  }

  const common = { order: saved, onSave: save, error };
  const stopProps = { error, focusStop, onSave: saveStop, onAdd: addStop, onRemove: removeStop };

  return (
    <div className="flex flex-col gap-4" data-order-info>
      <Section title="Маршрут" sub="Откуда, куда и когда" pending={pending}>
        <Row label="Дата заявки" field="createdAt">
          <CommitInput
            value={dayKeyOf(saved.createdAt)}
            onCommit={saveCreatedAt}
            resetKey={error}
            label="Дата заявки"
            invalid={error?.field === "createdAt"}
            type="date"
            max={today}
            maxLength={10}
          />
          {error?.field === "createdAt" && <FieldErrorText text={error.text} />}
        </Row>
        <StopGroup {...stopProps} kind="LOADING" stops={saved.loadingStops} />
        <TextRow {...common} field="loadingDate" label="Дата загрузки" type="date" />
        <StopGroup {...stopProps} kind="UNLOADING" stops={saved.unloadingStops} />
        <TextRow {...common} field="unloadingDate" label="Дата выгрузки" type="date" />
      </Section>

      <Section title="Груз и транспорт">
        <TextRow {...common} field="cargo" label="Груз" placeholder="Что везём" />
        <TextRow {...common} field="weightTons" label="Вес, т" inputMode="decimal" mono placeholder="0" />
        <TextRow {...common} field="volumeM3" label="Объём, м³" inputMode="decimal" mono placeholder="0" />
        <PillRow {...common} field="vehicleType" label="Тип кузова" add="Тип кузова" suggestions={VEHICLE_TYPES} />
      </Section>

      <Section title="Исполнитель">
        <CarrierFieldRow {...common} onPick={pickCarrier} onPickCompany={pickCompany} field="carrierName" label="Перевозчик" placeholder="ООО «Перевозчик»" />
        <CarrierFieldRow {...common} onPick={pickCarrier} onPickCompany={pickCompany} field="carrierInn" label="ИНН перевозчика" placeholder="10 или 12 цифр" />
        <TextRow {...common} field="carrierContact" label="Контакт перевозчика" placeholder="Имя, телефон" />
        <TextRow {...common} field="carrierEmail" label="E-mail перевозчика" type="email" inputMode="email" placeholder="mail@company.ru" />
        <TextRow {...common} field="driverName" label="Водитель" placeholder="Фамилия Имя" />
        <TextRow {...common} field="driverPhone" label="Телефон водителя" type="tel" inputMode="tel" mono placeholder="+7 900 000-00-00" />
        <TextRow {...common} field="vehiclePlate" label="Госномер" mono placeholder="А123ВС 777" />
        <Row label="Прицеп" field="hasTrailer">
          <label className="inline-flex w-fit cursor-pointer items-center gap-2 px-2 text-[0.8125rem] font-semibold">
            <input
              type="checkbox"
              checked={saved.hasTrailer}
              onChange={(e) => saveTrailer(e.target.checked)}
              data-order-trailer
              className="h-4 w-4 cursor-pointer rounded accent-[hsl(var(--primary))]"
            />
            Есть прицеп
          </label>
          {error?.field === "hasTrailer" && <p className="px-2 pt-0.5 text-xs font-medium text-destructive">{error.text}</p>}
        </Row>
        {/* Строка номера появляется только с отметкой «Есть прицеп» (0.14.2). */}
        {saved.hasTrailer && (
          <TextRow {...common} field="trailerPlate" label="Номер прицепа" mono placeholder="АА 1234 77" />
        )}
      </Section>

      <OrderItemsBlock {...common} onVat={saveVat} />
    </div>
  );
}

function Section({
  title,
  sub,
  pending,
  children,
}: {
  title: string;
  sub?: string;
  pending?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-visible" data-order-section={title}>
      <div className="flex items-start gap-2 px-5 pb-1.5 pt-4">
        <div>
          <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">{title}</h2>
          {sub && <p className="mt-0.5 text-[0.71875rem] text-ink-3">{sub}</p>}
        </div>
        {pending && <Loader2 className="mt-1 h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>
      <div className="flex flex-col px-5 pb-3">{children}</div>
    </Card>
  );
}

function Row({
  label,
  field,
  top,
  stop,
  children,
}: {
  label: string;
  field: string;
  top?: boolean;
  /** id точки маршрута, к которой относится строка. */
  stop?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[2.5rem] gap-3 border-b py-[0.1875rem] last:border-b-0",
        top ? "items-start" : "items-center",
      )}
      data-field={field}
      data-row={label}
      data-stop={stop}
    >
      <span className={cn("w-[10.5rem] shrink-0 text-[0.75rem] text-ink-3", top && "pt-1.5")}>{label}</span>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

function TextRow({
  order,
  field,
  label,
  onSave,
  error,
  type = "text",
  mono,
  inputMode,
  placeholder,
  multiline,
}: {
  order: OrderDTO;
  field: Field;
  label: string;
  onSave: (field: Field, value: string) => void;
  error: FieldError;
  type?: "text" | "tel" | "date" | "email";
  mono?: boolean;
  inputMode?: "decimal" | "tel" | "text" | "email";
  placeholder?: string;
  multiline?: boolean;
}) {
  const invalid = error?.field === field;
  return (
    <Row label={label} field={field} top={multiline}>
      <CommitInput
        value={shown(order, field)}
        onCommit={(v) => onSave(field, v)}
        resetKey={error}
        label={label}
        invalid={invalid}
        type={type}
        mono={mono}
        inputMode={inputMode}
        placeholder={placeholder}
        multiline={multiline}
        maxLength={multiline ? 2000 : 300}
      />
      {invalid && <FieldErrorText text={error.text} />}
    </Row>
  );
}

/** Поле ввода в строке карточки: сохраняет при выходе из поля (useCommitInput). */
function CommitInput({
  value,
  onCommit,
  resetKey,
  label,
  invalid,
  type = "text",
  mono,
  inputMode,
  placeholder,
  multiline,
  maxLength,
  max,
}: {
  value: string;
  onCommit: (value: string) => void;
  /** Смена значения (например, ошибки) — вернуть черновик к сохранённому. */
  resetKey?: unknown;
  label: string;
  invalid?: boolean;
  type?: "text" | "tel" | "date" | "email";
  mono?: boolean;
  inputMode?: "decimal" | "tel" | "text" | "email";
  placeholder?: string;
  multiline?: boolean;
  maxLength: number;
  /** Для даты — самая поздняя допустимая «YYYY-MM-DD». */
  max?: string;
}) {
  const handlers = {
    ...useCommitInput(value, onCommit, resetKey, multiline),
    "aria-label": label,
    "aria-invalid": invalid || undefined,
    placeholder,
    maxLength,
  };
  const cls = cn(
    INPUT,
    mono && "font-mono text-xs tracking-[0.01em]",
    type === "date" && "max-w-[11rem] [color-scheme:light] dark:[color-scheme:dark]",
    invalid && "border-destructive/60 bg-destructive-soft hover:border-destructive/60",
  );
  return multiline ? (
    <textarea {...handlers} rows={3} className={cn(cls, "h-auto min-h-[4.5rem] resize-y py-1.5 font-medium")} />
  ) : (
    <input {...handlers} type={type} inputMode={inputMode} max={max} className={cls} />
  );
}

const CARRIER_PICK_FIELDS = ["carrierName", "carrierInn", "carrierContact", "carrierEmail"] as const;

/**
 * «Перевозчик» и «ИНН перевозчика» (0.17.2): как TextRow, плюс подсказки из
 * справочника — выбор подставляет название, ИНН, контакт и e-mail; если в
 * справочнике ничего нет — компании DaData (0.18.3: название и ИНН).
 */
function CarrierFieldRow({
  order,
  field,
  label,
  onSave,
  onPick,
  onPickCompany,
  error,
  placeholder,
}: {
  order: OrderDTO;
  field: "carrierName" | "carrierInn";
  label: string;
  onSave: (field: Field, value: string) => void;
  onPick: (carrier: CarrierOption) => void;
  onPickCompany: (company: CompanySuggestion) => void;
  error: FieldError;
  placeholder: string;
}) {
  const invalid = error?.field === field;
  const setter = useRef<((value: string) => void) | null>(null);
  const handlers = useCommitInput(shown(order, field), (v) => onSave(field, v), error, false, setter);
  const isInn = field === "carrierInn";
  return (
    <Row label={label} field={field}>
      <CarrierSuggest
        query={handlers.value}
        onPick={(c) => {
          setter.current?.((isInn ? c.inn : c.name) ?? "");
          onPick(c);
        }}
        onPickCompany={(c) => {
          setter.current?.(isInn ? c.inn : c.name);
          onPickCompany(c);
        }}
      >
        <input
          {...handlers}
          aria-label={label}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          maxLength={isInn ? 20 : 300}
          inputMode={isInn ? "decimal" : undefined}
          className={cn(
            INPUT,
            isInn && "font-mono text-xs tracking-[0.01em]",
            invalid && "border-destructive/60 bg-destructive-soft hover:border-destructive/60",
          )}
        />
      </CarrierSuggest>
      {invalid && <FieldErrorText text={error.text} />}
    </Row>
  );
}

function FieldErrorText({ text }: { text: string }) {
  return <p className="px-2 pt-0.5 text-xs font-medium text-destructive">{text}</p>;
}

/** Где показать ошибку: поле заявки, поле точки маршрута или «+ Добавить город». */
type ErrorKey = Field | VatField | "hasTrailer" | "createdAt" | `stop:${string}:${StopKey}` | `add:${OrderStopKind}`;
type FieldError = { field: ErrorKey; text: string } | null;

/** Тип кузова пилюлей (0.14.1). Города — в точках маршрута (StopGroup). */
function PillRow({
  order,
  field,
  label,
  add,
  suggestions,
  onSave,
  error,
}: {
  order: OrderDTO;
  field: Field;
  label: string;
  /** Подпись поля ввода, когда значения нет: «+ Тип кузова». */
  add: string;
  suggestions: string[];
  onSave: (field: Field, value: string) => void;
  error: FieldError;
}) {
  return (
    <Row label={label} field={field}>
      <PillInput
        value={shown(order, field)}
        onSave={(v) => onSave(field, v)}
        label={label}
        add={add}
        suggestions={suggestions}
        listId={`order-${field}-pills`}
        dataField={field}
        resetKey={error}
      />
      {error?.field === field && <FieldErrorText text={error.text} />}
    </Row>
  );
}

/**
 * Значение пилюлей (0.14.1): зелёная пилюля с «×»; клик по пилюле —
 * изменить, пусто — поле «+ Город» с подсказками. У города (0.18.0) —
 * подсказки справочника (`city`): выбор передаёт в `onSave` id города
 * справочника; справа от пилюли — `note` (регион или «не из справочника»).
 */
function PillInput({
  value: saved,
  onSave,
  label,
  add,
  suggestions,
  listId,
  city,
  note,
  dataField,
  resetKey,
  autoFocus,
}: {
  value: string;
  onSave: (value: string, cityId?: string) => void;
  label: string;
  add: string;
  /** Подсказки (datalist `listId`). */
  suggestions?: string[];
  listId?: string;
  /** Подсказки справочника городов; `id` — сохранённый город справочника. */
  city?: { id: string | null };
  note?: React.ReactNode;
  dataField: string;
  /** Смена (например, ошибки) — вернуть сохранённое значение. */
  resetKey?: unknown;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState(saved); // оптимистично
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // Enter/Esc уже обработаны — следующий blur (в т. ч. при скрытии поля)
  // ничего не сохраняет. Иначе Esc сохранял бы набранный текст.
  const skipBlur = useRef(false);

  useEffect(() => setValue(saved), [saved, resetKey]);
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  function commit(next: string, cityId?: string) {
    const clean = next.trim();
    setEditing(false);
    setDraft("");
    if (clean === value && (cityId === undefined || cityId === city?.id)) return;
    setValue(clean);
    onSave(clean, cityId);
  }

  const showInput = editing || !value;
  const input = showInput && (
    <input
      ref={inputRef}
      value={draft}
      autoFocus={autoFocus}
      onChange={(e) => {
        skipBlur.current = false;
        setDraft(e.target.value);
      }}
      onFocus={() => {
        skipBlur.current = false;
        setEditing(true);
      }}
      onBlur={() => {
        if (skipBlur.current) {
          skipBlur.current = false;
          return;
        }
        if (editing) commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          skipBlur.current = true;
          commit(draft);
        } else if (e.key === "Escape") {
          e.preventDefault();
          skipBlur.current = true;
          setEditing(false);
          setDraft("");
          e.currentTarget.blur();
        }
      }}
      list={listId}
      maxLength={100}
      aria-label={label}
      placeholder={`+ ${add}`}
      className="h-7 w-full max-w-[16rem] rounded-full border border-dashed border-line-strong bg-transparent px-3 text-[0.78125rem] font-semibold placeholder:font-medium placeholder:text-ink-3 hover:border-[hsl(var(--money))] focus:border-solid focus:border-[hsl(var(--money))] focus:outline-none"
      autoComplete={city ? "off" : undefined}
    />
  );
  return (
    <div className="flex min-h-[2.125rem] min-w-0 items-center px-2" data-pill-field={dataField}>
      {input && city ? (
        <CitySuggest
          query={draft}
          onPick={(c) => {
            skipBlur.current = true;
            commit(c.name, c.id);
          }}
          className="w-full max-w-[16rem]"
        >
          {input}
        </CitySuggest>
      ) : input ? (
        input
      ) : (
        <TagChip tag={{ name: value, color: "emerald" }} size="md" className="relative gap-1 py-1 pl-3 pr-2 text-[0.8125rem] font-semibold">
          <button
            type="button"
            className="absolute inset-0 rounded-full"
            onClick={() => {
              setDraft(value);
              setEditing(true);
            }}
            aria-label={`Изменить: ${label}`}
            title="Изменить"
          />
          <button
            type="button"
            className="tag-chip-remove relative"
            onClick={() => commit("")}
            aria-label={`Убрать: ${value}`}
            title="Убрать"
          >
            <X className="h-3 w-3" />
          </button>
        </TagChip>
      )}
      {!input && note}
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Точки маршрута (0.15.0)
// ---------------------------------------------------------------------------

function stopsOf(o: OrderDTO, kind: OrderStopKind): OrderStopDTO[] {
  return kind === "LOADING" ? o.loadingStops : o.unloadingStops;
}

/**
 * Точки загрузки или выгрузки: у каждой — город (пилюля), улица и
 * ответственный (имя и телефон одним полем). Корзина справа от города удаляет
 * точку (если она не последняя), «+ Добавить город …» — новая точка.
 */
function StopGroup({
  kind,
  stops,
  error,
  focusStop,
  onSave,
  onAdd,
  onRemove,
}: {
  kind: OrderStopKind;
  stops: OrderStopDTO[];
  error: FieldError;
  focusStop: string | null;
  onSave: (stop: OrderStopDTO, key: StopKey, value: string, cityId?: string) => void;
  onAdd: (kind: OrderStopKind) => void;
  onRemove: (stop: OrderStopDTO) => void;
}) {
  const l = STOP_LABELS[kind];
  const many = stops.length > 1;
  const errorOf = (stop: OrderStopDTO, key: StopKey) =>
    error?.field === `stop:${stop.id}:${key}` ? error.text : null;
  const addError = error?.field === `add:${kind}` ? error.text : null;

  return (
    <>
      {stops.map((stop, i) => {
        const n = many ? ` ${i + 1}` : "";
        const cityError = errorOf(stop, "city");
        const streetError = errorOf(stop, "street");
        const contactError = errorOf(stop, "contact");
        return (
          <Fragment key={stop.id}>
            <Row label={`${l.city}${n}`} field={`${kind}-city`} stop={stop.id}>
              <div className="flex min-w-0 items-center gap-1">
                <div className="min-w-0 flex-1">
                  <PillInput
                    value={stop.city ?? ""}
                    onSave={(v, cityId) => onSave(stop, "city", v, cityId)}
                    label={`${l.city}${n}`}
                    add="Город"
                    city={{ id: stop.cityId }}
                    note={
                      stop.cityId ? (
                        stop.cityRegion && (
                          <span className="ml-2 min-w-0 truncate text-xs text-muted-foreground" data-city-region>
                            {stop.cityRegion}
                          </span>
                        )
                      ) : (
                        stop.city && <NotInDirectory className="ml-2 shrink-0" />
                      )
                    }
                    dataField={`${kind}-city`}
                    resetKey={cityError}
                    autoFocus={focusStop === stop.id}
                  />
                </div>
                {many && (
                  <button
                    type="button"
                    onClick={() => onRemove(stop)}
                    aria-label={`Удалить точку: ${l.city}${n}`}
                    title="Удалить точку"
                    data-stop-remove
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-destructive-soft hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {cityError && <FieldErrorText text={cityError} />}
            </Row>
            <Row label="Улица" field={`${kind}-street`} stop={stop.id}>
              <CommitInput
                value={stop.street ?? ""}
                onCommit={(v) => onSave(stop, "street", v)}
                resetKey={streetError}
                label={`${l.street}${n}`}
                invalid={!!streetError}
                placeholder="ул. Складская, 1"
                maxLength={STOP_LIMITS.street}
              />
              {streetError && <FieldErrorText text={streetError} />}
            </Row>
            <Row label="Ответственный" field={`${kind}-contact`} stop={stop.id}>
              <CommitInput
                value={stop.contact ?? ""}
                onCommit={(v) => onSave(stop, "contact", v)}
                resetKey={contactError}
                label={`${l.contact}${n}`}
                invalid={!!contactError}
                placeholder="Имя, телефон"
                maxLength={STOP_LIMITS.contact}
              />
              {contactError && <FieldErrorText text={contactError} />}
            </Row>
          </Fragment>
        );
      })}
      {stops.length < MAX_STOPS_PER_KIND && (
        <div className="flex flex-col border-b py-1.5 last:border-b-0" data-stop-add={kind}>
          <button
            type="button"
            onClick={() => onAdd(kind)}
            className="ml-[11.25rem] inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary-soft"
          >
            <Plus className="h-3.5 w-3.5" />
            {l.add}
          </button>
          {addError && <p className="ml-[11.25rem] px-2 text-xs font-medium text-destructive">{addError}</p>}
        </div>
      )}
    </>
  );
}

/**
 * Поле ввода с сохранением при выходе из поля: Enter — сохранить
 * (в многострочном — Shift+Enter перенос), Esc — отменить правку.
 */
function useCommitInput(
  value: string,
  onCommit: (value: string) => void,
  resetKey?: unknown,
  multiline?: boolean,
  /** Сюда кладётся setDraft — чтобы подставить значение снаружи (подсказки перевозчика). */
  draftSetter?: { current: ((value: string) => void) | null },
) {
  const [draft, setDraft] = useState(value);
  if (draftSetter) draftSetter.current = setDraft;
  const focused = useRef(false);
  const skipBlur = useRef(false);

  // Новое значение с сервера (или откат после ошибки) — если поле не в фокусе.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value, resetKey]);

  return {
    value: draft,
    autoComplete: "off",
    onFocus: () => {
      focused.current = true;
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(e.target.value),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === "Enter" && (!multiline || !e.shiftKey)) {
        e.preventDefault();
        e.currentTarget.blur();
      } else if (e.key === "Escape") {
        e.preventDefault();
        skipBlur.current = true;
        setDraft(value);
        e.currentTarget.blur();
      }
    },
    onBlur: () => {
      focused.current = false;
      if (skipBlur.current) {
        skipBlur.current = false;
        return;
      }
      onCommit(draft);
    },
  };
}

// ---------------------------------------------------------------------------
// Позиции заказа / Прочая информация (0.13.1)
// ---------------------------------------------------------------------------

/** Название единственной позиции заявки. */
export const ORDER_PRODUCT = "Транспортно-экспедиционное обслуживание";

type Tab = "items" | "other";

function OrderItemsBlock({
  order,
  onSave,
  onVat,
  error,
}: {
  order: OrderDTO;
  onSave: (field: Field, value: string) => void;
  onVat: (field: VatField, value: VatRate) => void;
  error: FieldError;
}) {
  const [tab, setTab] = useState<Tab>("items");
  const margin = orderMargin(order);
  const itemsError = error && ["clientRate", "carrierRate", "clientVat", "carrierVat"].includes(error.field) ? error : null;
  const tabs: { id: Tab; label: string }[] = [
    { id: "items", label: "Позиции заказа" },
    { id: "other", label: "Прочая информация" },
  ];

  return (
    <Card className="overflow-hidden" data-order-section="Позиции заказа">
      <div role="tablist" aria-label="Позиции и прочая информация" className="flex gap-1 border-b px-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`order-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`order-panel-${t.id}`}
            data-order-tab={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "relative -mb-px border-b-2 px-2.5 pb-2.5 pt-3 text-[0.8125rem] font-semibold transition-colors",
              tab === t.id
                ? "border-primary text-foreground"
                : "border-transparent text-ink-3 hover:text-muted-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id="order-panel-items" role="tabpanel" aria-labelledby="order-tab-items" hidden={tab !== "items"} data-order-items>
        <div className="p-3">
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[46rem] border-collapse text-[0.8125rem]">
              <thead className="bg-surface-2 text-[0.65625rem] font-semibold uppercase tracking-[0.06em] text-ink-3">
                <tr>
                  <th rowSpan={2} className="border-b border-r px-3.5 py-2 text-left font-semibold">
                    Продукт
                  </th>
                  <th colSpan={3} className="border-b border-r px-3.5 py-2.5 text-left font-semibold">
                    Заказчик
                  </th>
                  <th colSpan={3} className="border-b px-3.5 py-2.5 text-left font-semibold">
                    Перевозчик
                  </th>
                </tr>
                <tr>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Цена</th>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Налог</th>
                  <th className="border-b border-r px-3.5 py-2.5 text-right font-semibold">Налог исключён</th>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Цена</th>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Налог</th>
                  <th className="border-b px-3.5 py-2.5 text-right font-semibold">Налог исключён</th>
                </tr>
              </thead>
              <tbody>
                <tr className="align-middle">
                  <td className="border-r px-3.5 py-3 font-semibold leading-snug">{ORDER_PRODUCT}</td>
                  <PriceCells order={order} side="client" onSave={onSave} onVat={onVat} error={error} />
                  <PriceCells order={order} side="carrier" onSave={onSave} onVat={onVat} error={error} last />
                </tr>
              </tbody>
            </table>
          </div>
          {itemsError && <p className="px-2 pt-3 text-xs font-medium text-destructive">{itemsError.text}</p>}
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-2 pt-2">
            <span className="text-[0.8125rem] text-ink-3">Маржа</span>
            <span
              data-order-margin
              className={cn(
                "font-mono text-base font-bold tabular-nums",
                margin == null ? "text-ink-4" : margin < 0 ? "text-destructive" : "text-money",
              )}
            >
              {margin == null ? "—" : `${margin < 0 ? "−" : "+"} ${formatMoney(Math.abs(margin))} ₽`}
            </span>
          </div>
        </div>
      </div>

      <div id="order-panel-other" role="tabpanel" aria-labelledby="order-tab-other" hidden={tab !== "other"} data-order-other>
        <div className="flex flex-col px-5 py-2">
          <TextRow order={order} onSave={onSave} error={error} field="comment" label="Комментарий" multiline placeholder="Особые условия, контакты на складе…" />
        </div>
      </div>
    </Card>
  );
}

/** Цена, налог и сумма без налога для заказчика или перевозчика. */
function PriceCells({
  order,
  side,
  onSave,
  onVat,
  error,
  last,
}: {
  order: OrderDTO;
  side: "client" | "carrier";
  onSave: (field: Field, value: string) => void;
  onVat: (field: VatField, value: VatRate) => void;
  error: FieldError;
  last?: boolean;
}) {
  const priceField: Field = side === "client" ? "clientRate" : "carrierRate";
  const vatField: VatField = side === "client" ? "clientVat" : "carrierVat";
  const who = side === "client" ? "заказчика" : "перевозчика";
  const price = useCommitInput(shown(order, priceField), (v) => onSave(priceField, v), error);
  const net = withoutVat(order[priceField] as number | null, order[vatField]);
  const invalid = error?.field === priceField;

  return (
    <>
      <td className="px-3.5 py-3">
        <input
          {...price}
          aria-label={`Цена ${who}`}
          aria-invalid={invalid || undefined}
          inputMode="decimal"
          placeholder="0"
          maxLength={20}
          data-order-price={side}
          className={cn(
            "h-[2.125rem] w-[8.5rem] rounded-lg border bg-surface-2 px-2.5 font-mono text-[0.8125rem] font-semibold tabular-nums transition-[border-color,box-shadow] placeholder:font-normal placeholder:text-ink-4 hover:border-ink-4 focus:border-primary focus:bg-card focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none",
            invalid && "border-destructive/60 bg-destructive-soft",
          )}
        />
      </td>
      <td className="px-3.5 py-3">
        <div className="relative w-fit">
          <select
            value={order[vatField]}
            onChange={(e) => onVat(vatField, e.target.value as VatRate)}
            aria-label={`Налог ${who}`}
            data-order-vat={side}
            className="h-[2.125rem] cursor-pointer appearance-none rounded-lg border bg-surface-2 pl-2.5 pr-8 text-[0.8125rem] font-semibold transition-[border-color,box-shadow] hover:border-ink-4 focus:border-primary focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none"
          >
            {VAT_RATES.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        </div>
      </td>
      <td
        className={cn("whitespace-nowrap px-3.5 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground", !last && "border-r")}
        data-order-net={side}
      >
        {net == null ? "—" : `${formatMoney(Math.round(net))} ₽`}
      </td>
    </>
  );
}
