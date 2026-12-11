"use client";

// Общие части карточек заявки: строки, поля ввода с сохранением при выходе
// из поля (useCommitInput), ошибки у поля, типы полей.
// Часть страницы заявки (разбита в 0.19.9) — см. ./index.ts.

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { OrderDTO, OrderPatch, OrderStopKind } from "@/lib/types";

/** Поля заявки, редактируемые на странице (текстом). Точки маршрута — отдельно. */
export type Field = Exclude<keyof OrderPatch, "clientVat" | "carrierVat" | "hasTrailer">;
export type StopKey = "city" | "street" | "contact";
export type VatField = "clientVat" | "carrierVat";

export const NUMBER_FIELDS: Field[] = ["weightTons", "volumeM3", "clientRate", "carrierRate"];
export const DATE_FIELDS: Field[] = ["loadingDate", "unloadingDate"];

/** Значение поля для показа в поле ввода. */
export function shown(o: OrderDTO, field: Field): string {
  const v = o[field];
  if (v == null || typeof v === "boolean") return "";
  return typeof v === "number" ? String(v).replace(".", ",") : v;
}

export const INPUT =
  "h-[2.125rem] w-full min-w-0 rounded-lg border border-transparent bg-transparent px-2 text-[0.8125rem] font-semibold text-foreground transition-[background-color,border-color,box-shadow] placeholder:font-normal placeholder:text-ink-4 hover:border-border hover:bg-surface-2 focus:border-primary focus:bg-card focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none";

export function Section({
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

export function Row({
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

export function TextRow({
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
export function CommitInput({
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
  type?: "text" | "tel" | "date" | "time" | "email";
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
    type === "time" && "max-w-[7rem] [color-scheme:light] dark:[color-scheme:dark]",
    invalid && "border-destructive/60 bg-destructive-soft hover:border-destructive/60",
  );
  return multiline ? (
    <textarea {...handlers} rows={3} className={cn(cls, "h-auto min-h-[4.5rem] resize-y py-1.5 font-medium")} />
  ) : (
    <input {...handlers} type={type} inputMode={inputMode} max={max} className={cls} />
  );
}

export function FieldErrorText({ text }: { text: string }) {
  return <p className="px-2 pt-0.5 text-xs font-medium text-destructive">{text}</p>;
}

/** Где показать ошибку: поле заявки, поле точки маршрута или «+ Добавить город». */
export type ErrorKey = Field | VatField | "hasTrailer" | "createdAt" | `stop:${string}:${StopKey}` | `add:${OrderStopKind}`;
export type FieldError = { field: ErrorKey; text: string } | null;

/**
 * Поле ввода с сохранением при выходе из поля: Enter — сохранить
 * (в многострочном — Shift+Enter перенос), Esc — отменить правку.
 */
export function useCommitInput(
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
