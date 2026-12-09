"use client";

// Значение пилюлей (тип кузова, город точки маршрута).
// Часть страницы заявки (разбита в 0.19.9) — см. ./index.ts.

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { TagChip } from "@/components/tag-chip";
import { CitySuggest } from "@/components/cities/city-suggest";
import type { OrderDTO } from "@/lib/types";
import { type Field, type FieldError, FieldErrorText, Row, shown } from "./fields";

/** Тип кузова пилюлей (0.14.1). Города — в точках маршрута (StopGroup). */
export function PillRow({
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
export function PillInput({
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
