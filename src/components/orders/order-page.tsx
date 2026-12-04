"use client";

// Страница заявки (0.13): полоса статусов, карточки с полями (редактируются
// сразу, как на странице лида), действия в шапке. Чаттер — LeadChatter с orderId.

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, MoreHorizontal, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SaveIndicator } from "@/components/leads/lead-header-actions";
import { deleteOrder, setOrderNumber, setOrderStatus, updateOrder } from "@/actions/orders";
import { ORDER_STATUSES, VAT_RATES, VEHICLE_TYPES } from "@/lib/constants";
import { orderMargin, withoutVat } from "@/lib/order-money";
import { TagChip } from "@/components/tag-chip";
import { parseNumberInput } from "@/lib/order-filters";
import { safe } from "@/lib/safe-action";
import { trackSave } from "@/lib/save-state";
import { cn, formatMoney } from "@/lib/utils";
import type { OrderDTO, OrderInput, OrderStatus, VatRate } from "@/lib/types";

/** Поля заявки, редактируемые на странице (текстом). */
type Field = Exclude<keyof OrderInput, "status" | "clientVat" | "carrierVat" | "number" | "hasTrailer">;
type VatField = "clientVat" | "carrierVat";

const NUMBER_FIELDS: Field[] = ["weightTons", "volumeM3", "clientRate", "carrierRate"];
const DATE_FIELDS: Field[] = ["loadingDate", "unloadingDate"];

function toInput(o: OrderDTO): OrderInput {
  return {
    status: o.status,
    loadingAddress: o.loadingAddress,
    unloadingAddress: o.unloadingAddress,
    loadingDate: o.loadingDate,
    unloadingDate: o.unloadingDate,
    cargo: o.cargo,
    weightTons: o.weightTons,
    volumeM3: o.volumeM3,
    vehicleType: o.vehicleType,
    clientRate: o.clientRate,
    carrierRate: o.carrierRate,
    clientVat: o.clientVat,
    carrierVat: o.carrierVat,
    carrierName: o.carrierName,
    carrierInn: o.carrierInn,
    carrierContact: o.carrierContact,
    hasTrailer: o.hasTrailer,
    trailerPlate: o.trailerPlate,
    loadingCity: o.loadingCity,
    unloadingCity: o.unloadingCity,
    driverName: o.driverName,
    driverPhone: o.driverPhone,
    vehiclePlate: o.vehiclePlate,
    comment: o.comment,
  };
}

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

/** Статусы заявки пилюлями (как этапы лида); клик — сменить статус. */
export function OrderStatusStrip({ orderId, status }: { orderId: string; status: OrderStatus }) {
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
      <div
        role="group"
        aria-label="Статус заявки"
        data-order-status-strip
        className="flex min-w-0 items-center gap-[0.1875rem] overflow-x-auto rounded-full border bg-card p-1 shadow-xs"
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
}: {
  orderId: string;
  number: number;
  /** Куда перейти после удаления. */
  afterDelete: string;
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
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={() => {
            if (!pending && !error) commit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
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

// ---------------------------------------------------------------------------
// Карточки с полями
// ---------------------------------------------------------------------------

export function OrderInfoCards({ order, cities = [] }: { order: OrderDTO; cities?: string[] }) {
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
    const input = toInput(saved) as unknown as Record<string, unknown>;
    if (isNum) {
      const n = parseNumberInput(value);
      if (n !== null && (Number.isNaN(n) || n < 0)) {
        setError({ field, text: "Укажите неотрицательное число" });
        return;
      }
      input[field] = n;
    } else {
      if ((field === "loadingAddress" || field === "unloadingAddress") && !value) {
        setError({ field, text: field === "loadingAddress" ? "Укажите адрес загрузки" : "Укажите адрес выгрузки" });
        return;
      }
      input[field] = value || null;
    }
    submit(field, input as unknown as OrderInput);
  }

  function saveVat(field: VatField, value: VatRate) {
    if (saved[field] === value) return;
    const prev = saved;
    setSaved({ ...saved, [field]: value }); // сразу пересчитываем «без налога»
    submit(field, { ...toInput(saved), [field]: value }, prev);
  }

  function saveTrailer(has: boolean) {
    if (saved.hasTrailer === has) return;
    const prev = saved;
    const patch = { hasTrailer: has, trailerPlate: has ? saved.trailerPlate : null };
    setSaved({ ...saved, ...patch });
    submit("hasTrailer", { ...toInput(saved), ...patch }, prev);
  }

  function submit(field: ErrorKey, input: OrderInput, rollback?: OrderDTO) {
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(updateOrder)(saved.id, input));
      if (!res.ok || !("order" in res) || !res.order) {
        if (rollback) setSaved(rollback);
        setError({ field, text: ("error" in res && res.error) || "Не удалось сохранить" });
        return;
      }
      setSaved(res.order);
      router.refresh();
    });
  }

  const common = { order: saved, onSave: save, error };

  return (
    <div className="flex flex-col gap-4" data-order-info>
      <Section title="Маршрут" sub="Откуда, куда и когда" pending={pending}>
        <PillRow {...common} field="loadingCity" label="Город загрузки" add="Город" suggestions={cities} />
        <TextRow {...common} field="loadingAddress" label="Адрес загрузки" placeholder="Улица, дом, склад" />
        <PillRow {...common} field="unloadingCity" label="Город выгрузки" add="Город" suggestions={cities} />
        <TextRow {...common} field="unloadingAddress" label="Адрес выгрузки" placeholder="Улица, дом, склад" />
        <TextRow {...common} field="loadingDate" label="Дата загрузки" type="date" />
        <TextRow {...common} field="unloadingDate" label="Дата выгрузки" type="date" />
      </Section>

      <Section title="Груз и транспорт">
        <TextRow {...common} field="cargo" label="Груз" placeholder="Что везём" />
        <TextRow {...common} field="weightTons" label="Вес, т" inputMode="decimal" mono placeholder="0" />
        <TextRow {...common} field="volumeM3" label="Объём, м³" inputMode="decimal" mono placeholder="0" />
        <PillRow {...common} field="vehicleType" label="Тип кузова" add="Тип кузова" suggestions={VEHICLE_TYPES} />
      </Section>

      <Section title="Исполнитель">
        <TextRow {...common} field="carrierName" label="Перевозчик" placeholder="ООО «Перевозчик»" />
        <TextRow {...common} field="carrierInn" label="ИНН перевозчика" inputMode="decimal" mono placeholder="10 или 12 цифр" />
        <TextRow {...common} field="carrierContact" label="Контакт перевозчика" placeholder="Имя, телефон" />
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
        <TextRow {...common} field="trailerPlate" label="Номер прицепа" mono placeholder={saved.hasTrailer ? "АА 1234 77" : "Отметьте «Есть прицеп»"} disabled={!saved.hasTrailer} />
        <TextRow {...common} field="driverName" label="Водитель" placeholder="Фамилия Имя" />
        <TextRow {...common} field="driverPhone" label="Телефон водителя" type="tel" inputMode="tel" mono placeholder="+7 900 000-00-00" />
        <TextRow {...common} field="vehiclePlate" label="Госномер" mono placeholder="А123ВС 777" />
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
  children,
}: {
  label: string;
  field: string;
  top?: boolean;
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
  suggestions,
  multiline,
  disabled,
}: {
  order: OrderDTO;
  field: Field;
  label: string;
  onSave: (field: Field, value: string) => void;
  error: FieldError;
  disabled?: boolean;
  type?: "text" | "tel" | "date";
  mono?: boolean;
  inputMode?: "decimal" | "tel" | "text";
  placeholder?: string;
  suggestions?: string[];
  multiline?: boolean;
}) {
  const listId = suggestions?.length ? `order-${field}-list` : undefined;
  const invalid = error?.field === field;
  const handlers = {
    ...useCommitInput(order, field, onSave, error, multiline),
    "aria-label": label,
    "aria-invalid": invalid || undefined,
    placeholder,
    disabled,
  };
  const cls = cn(
    INPUT,
    mono && "font-mono text-xs tracking-[0.01em]",
    type === "date" && "max-w-[11rem] [color-scheme:light] dark:[color-scheme:dark]",
    invalid && "border-destructive/60 bg-destructive-soft hover:border-destructive/60",
    disabled && "cursor-not-allowed opacity-60 hover:border-transparent hover:bg-transparent",
  );

  return (
    <Row label={label} field={field} top={multiline}>
      {multiline ? (
        <textarea {...handlers} rows={3} maxLength={2000} className={cn(cls, "h-auto min-h-[4.5rem] resize-y py-1.5 font-medium")} />
      ) : (
        <input {...handlers} type={type} inputMode={inputMode} list={listId} maxLength={300} className={cls} />
      )}
      {listId && (
        <datalist id={listId}>
          {suggestions!.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {invalid && <p className="px-2 pt-0.5 text-xs font-medium text-destructive">{error.text}</p>}
    </Row>
  );
}

type ErrorKey = Field | VatField | "hasTrailer";
type FieldError = { field: ErrorKey; text: string } | null;

/**
 * Значение пилюлей (0.14.1): город, тип кузова. Зелёная пилюля с «×»;
 * клик по пилюле — изменить, пусто — поле «+ Город» с подсказками.
 */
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
  /** Подпись поля ввода, когда значения нет: «+ Город». */
  add: string;
  suggestions: string[];
  onSave: (field: Field, value: string) => void;
  error: FieldError;
}) {
  const saved = shown(order, field);
  const [value, setValue] = useState(saved); // оптимистично
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const invalid = error?.field === field;
  const listId = `order-${field}-pills`;

  useEffect(() => setValue(saved), [saved, error]);
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  function commit(next: string) {
    const clean = next.trim();
    setEditing(false);
    setDraft("");
    if (clean === value) return;
    setValue(clean);
    onSave(field, clean);
  }

  const showInput = editing || !value;
  return (
    <Row label={label} field={field}>
      <div className="flex min-h-[2.125rem] items-center px-2" data-pill-field={field}>
        {showInput ? (
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => setEditing(true)}
            onBlur={() => {
              if (editing) commit(draft);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit(draft);
              } else if (e.key === "Escape") {
                e.preventDefault();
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
          />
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
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      {invalid && <p className="px-2 pt-0.5 text-xs font-medium text-destructive">{error.text}</p>}
    </Row>
  );
}

/**
 * Поле ввода с сохранением при выходе из поля: Enter — сохранить
 * (в многострочном — Shift+Enter перенос), Esc — отменить правку.
 */
function useCommitInput(
  order: OrderDTO,
  field: Field,
  onSave: (field: Field, value: string) => void,
  error: FieldError,
  multiline?: boolean,
) {
  const value = shown(order, field);
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const skipBlur = useRef(false);

  // Новое значение с сервера (или откат после ошибки) — если поле не в фокусе.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value, error]);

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
      onSave(field, draft);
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
  const price = useCommitInput(order, priceField, onSave, error);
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
