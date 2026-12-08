"use client";

import { useMemo, useRef, useState } from "react";
import { listCarrierOptions } from "@/actions/carriers";
import { safe } from "@/lib/safe-action";
import { cn } from "@/lib/utils";
import { CompanyOption, DadataCredit, useCompanySuggestions } from "@/components/companies/company-suggest";
import type { CarrierOption, CompanySuggestion } from "@/lib/types";

const MAX_ITEMS = 8;

function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е").replace(/[«»"'“”„`]/g, "");
}

/** Перевозчики справочника, подходящие под ввод: каждое слово — в названии или ИНН. */
export function matchCarriers(list: CarrierOption[], query: string): CarrierOption[] {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return list
    .filter((c) => {
      const hay = normalize(`${c.name} ${c.inn ?? ""}`);
      return words.every((w) => hay.includes(w));
    })
    .slice(0, MAX_ITEMS);
}

/**
 * Подсказки из справочника перевозчиков (0.17.2) под полем «Перевозчик» или
 * «ИНН перевозчика»: ищет по названию и ИНН; выбор (клик, ↑↓ + Enter)
 * вызывает `onPick` — форма подставляет ИНН, контакт и e-mail (их можно
 * поправить). Справочник загружается при первом фокусе. Поле ввода — `children`:
 * события фокуса и клавиш ловятся на обёртке (Enter/Esc — до обработчиков поля).
 * С 0.18.3: если в справочнике ничего не нашлось — компании DaData (по полному
 * ИНН или названию); выбор вызывает `onPickCompany` (название и ИНН).
 */
export function CarrierSuggest({
  query,
  onPick,
  onPickCompany,
  children,
  className,
}: {
  query: string;
  onPick: (carrier: CarrierOption) => void;
  onPickCompany?: (company: CompanySuggestion) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const [list, setList] = useState<CarrierOption[] | null>(null);
  const loading = useRef(false);
  const [focused, setFocused] = useState(false);
  // Закрыто выбором или Esc — до следующего ввода.
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(0);

  const own = useMemo(() => (list ? matchCarriers(list, query) : []), [list, query]);
  const extra = useCompanySuggestions(query, !!onPickCompany && focused && !closed && !!list && own.length === 0);
  type Item = { kind: "own"; carrier: CarrierOption } | { kind: "dadata"; company: CompanySuggestion };
  const items: Item[] = [...own.map((carrier) => ({ kind: "own" as const, carrier })), ...extra.map((company) => ({ kind: "dadata" as const, company }))];
  const open = focused && items.length > 0 && !closed;

  function load() {
    if (list || loading.current) return;
    loading.current = true;
    void safe(listCarrierOptions)().then((res) => {
      loading.current = false;
      if (res.ok) setList(res.carriers);
    });
  }

  function pick(item: Item) {
    setClosed(true);
    if (item.kind === "own") onPick(item.carrier);
    else onPickCompany?.(item.company);
  }

  return (
    <div
      className={cn("relative", className)}
      onFocus={() => {
        setFocused(true);
        load();
      }}
      onBlur={() => setFocused(false)}
      onChange={() => {
        setActive(0);
        setClosed(false);
      }}
      onKeyDownCapture={(e) => {
        if (!open) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const d = e.key === "ArrowDown" ? 1 : -1;
          setActive((i) => (i + d + items.length) % items.length);
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          pick(items[Math.min(active, items.length - 1)]);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setClosed(true);
        }
      }}
    >
      {children}
      {open && (
        <ul
          role="listbox"
          aria-label="Перевозчики из справочника"
          data-carrier-suggest
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[17rem] overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {items.map((item, i) => {
            const c = item.kind === "own" ? item.carrier : null;
            return (
              <li
                key={c ? c.id : `dadata:${item.kind === "dadata" ? item.company.inn : ""}`}
                role="option"
                aria-selected={i === active}
                data-carrier-option={c?.id}
                data-company-option={item.kind === "dadata" ? item.company.inn : undefined}
                onMouseDown={(e) => {
                  e.preventDefault(); // фокус остаётся в поле
                  pick(item);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  "cursor-pointer rounded-md px-2.5 py-1.5 text-[0.8125rem]",
                  i === active ? "bg-surface-hover" : "",
                )}
              >
                {item.kind === "dadata" ? (
                  <CompanyOption c={item.company} />
                ) : (
                  <>
                    <div className="truncate font-semibold">{item.carrier.name}</div>
                    {(item.carrier.inn || item.carrier.contact) && (
                      <div className="truncate text-xs text-muted-foreground">
                        {[item.carrier.inn ? `ИНН ${item.carrier.inn}` : null, item.carrier.contact].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
          {extra.length > 0 && <DadataCredit />}
        </ul>
      )}
    </div>
  );
}
