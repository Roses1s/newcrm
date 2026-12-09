"use client";

// Поля «Перевозчик» и «ИНН перевозчика» с подсказками справочника и DaData.
// Часть страницы заявки (разбита в 0.19.9) — см. ./index.ts.

import { useRef } from "react";
import { cn } from "@/lib/utils";
import { CarrierSuggest } from "@/components/carriers/carrier-suggest";
import type { CarrierOption, CompanySuggestion, OrderDTO } from "@/lib/types";
import { type Field, type FieldError, FieldErrorText, INPUT, Row, shown, useCommitInput } from "./fields";

export const CARRIER_PICK_FIELDS = ["carrierName", "carrierInn", "carrierContact", "carrierEmail"] as const;

/**
 * «Перевозчик» и «ИНН перевозчика» (0.17.2): как TextRow, плюс подсказки из
 * справочника — выбор подставляет название, ИНН, контакт и e-mail; если в
 * справочнике ничего нет — компании DaData (0.18.3: название и ИНН).
 */
export function CarrierFieldRow({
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
