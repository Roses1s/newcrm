"use client";

// Страница заявки (0.13): полоса статусов, карточки с полями (редактируются
// сразу, как на странице лида), действия в шапке. Чаттер — LeadChatter с orderId.

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SaveIndicator } from "@/components/leads/lead-header-actions";
import { deleteOrder, setOrderStatus, updateOrder } from "@/actions/orders";
import { ORDER_STATUSES, VEHICLE_TYPES } from "@/lib/constants";
import { parseNumberInput } from "@/lib/order-filters";
import { safe } from "@/lib/safe-action";
import { trackSave } from "@/lib/save-state";
import { cn, formatMoney, orderMargin } from "@/lib/utils";
import type { OrderDTO, OrderInput, OrderStatus } from "@/lib/types";

/** Поля заявки, редактируемые на странице. */
type Field = Exclude<keyof OrderInput, "status">;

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
    carrierName: o.carrierName,
    driverName: o.driverName,
    driverPhone: o.driverPhone,
    vehiclePlate: o.vehiclePlate,
    comment: o.comment,
  };
}

/** Значение поля для показа в поле ввода. */
function shown(o: OrderDTO, field: Field): string {
  const v = o[field];
  if (v == null) return "";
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
// Карточки с полями
// ---------------------------------------------------------------------------

export function OrderInfoCards({ order }: { order: OrderDTO }) {
  const router = useRouter();
  const [saved, setSaved] = useState(order);
  const [error, setError] = useState<{ field: Field; text: string } | null>(null);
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
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(updateOrder)(saved.id, input as unknown as OrderInput));
      if (!res.ok || !("order" in res) || !res.order) {
        setError({ field, text: ("error" in res && res.error) || "Не удалось сохранить" });
        return;
      }
      setSaved(res.order);
      router.refresh();
    });
  }

  const common = { order: saved, onSave: save, error };
  const margin = orderMargin(saved);

  return (
    <div className="flex flex-col gap-4" data-order-info>
      <Section title="Маршрут" sub="Откуда, куда и когда" pending={pending}>
        <TextRow {...common} field="loadingAddress" label="Откуда" placeholder="Город, адрес загрузки" />
        <TextRow {...common} field="unloadingAddress" label="Куда" placeholder="Город, адрес выгрузки" />
        <TextRow {...common} field="loadingDate" label="Дата загрузки" type="date" />
        <TextRow {...common} field="unloadingDate" label="Дата выгрузки" type="date" />
      </Section>

      <Section title="Груз и транспорт">
        <TextRow {...common} field="cargo" label="Груз" placeholder="Что везём" />
        <TextRow {...common} field="weightTons" label="Вес, т" inputMode="decimal" mono placeholder="0" />
        <TextRow {...common} field="volumeM3" label="Объём, м³" inputMode="decimal" mono placeholder="0" />
        <TextRow {...common} field="vehicleType" label="Тип ТС" placeholder="Тент 20 т" suggestions={VEHICLE_TYPES} />
      </Section>

      <Section title="Финансы">
        <TextRow {...common} field="clientRate" label="Ставка клиента, ₽" inputMode="decimal" mono placeholder="0" />
        <TextRow {...common} field="carrierRate" label="Ставка перевозчика, ₽" inputMode="decimal" mono placeholder="0" />
        <Row label="Маржа" field="margin">
          <span
            className={cn(
              "px-2 font-mono text-[0.8125rem] font-semibold tabular-nums",
              margin == null ? "text-ink-4" : margin < 0 ? "text-destructive" : "text-money",
            )}
            data-order-margin
          >
            {margin == null ? "—" : `${formatMoney(margin)} ₽`}
          </span>
        </Row>
      </Section>

      <Section title="Исполнитель">
        <TextRow {...common} field="carrierName" label="Перевозчик" placeholder="ООО «Перевозчик»" />
        <TextRow {...common} field="driverName" label="Водитель" placeholder="Фамилия Имя" />
        <TextRow {...common} field="driverPhone" label="Телефон водителя" type="tel" inputMode="tel" mono placeholder="+7 900 000-00-00" />
        <TextRow {...common} field="vehiclePlate" label="Госномер" mono placeholder="А123ВС 777" />
      </Section>

      <Section title="Комментарий">
        <TextRow {...common} field="comment" label="Комментарий" multiline placeholder="Особые условия, контакты на складе…" />
      </Section>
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
}: {
  order: OrderDTO;
  field: Field;
  label: string;
  onSave: (field: Field, value: string) => void;
  error: { field: Field; text: string } | null;
  type?: "text" | "tel" | "date";
  mono?: boolean;
  inputMode?: "decimal" | "tel" | "text";
  placeholder?: string;
  suggestions?: string[];
  multiline?: boolean;
}) {
  const value = shown(order, field);
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const skipBlur = useRef(false);
  const listId = suggestions?.length ? `order-${field}-list` : undefined;
  const invalid = error?.field === field;

  // Новое значение с сервера (или откат после ошибки) — если поле не в фокусе.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value, error]);

  const handlers = {
    value: draft,
    "aria-label": label,
    "aria-invalid": invalid || undefined,
    placeholder,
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
  const cls = cn(
    INPUT,
    mono && "font-mono text-xs tracking-[0.01em]",
    type === "date" && "max-w-[11rem] [color-scheme:light] dark:[color-scheme:dark]",
    invalid && "border-destructive/60 bg-destructive-soft hover:border-destructive/60",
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
