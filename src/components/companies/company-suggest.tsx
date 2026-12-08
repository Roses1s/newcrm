"use client";

import { useEffect, useState } from "react";
import { companyQueryKey } from "@/lib/dadata-core";
import { cn } from "@/lib/utils";
import type { CompanyStatus, CompanySuggestion } from "@/lib/types";

// ---------------------------------------------------------------------------
// Подсказки компаний DaData (0.18.3): браузер спрашивает наш сервер
// (/api/companies/suggest), ключ DaData знает только сервер. Запрос — после
// паузы в наборе: по полному ИНН (10 или 12 цифр) или названию от 3 букв.
// Ответы запоминаются на странице. Сервер ответил «ключа нет» — больше не
// спрашиваем до перезагрузки.
// ---------------------------------------------------------------------------

const DEBOUNCE_MS = 400;
const CLIENT_CACHE_MAX = 300;
const cache = new Map<string, CompanySuggestion[]>();
let off = false;

/** Компании DaData под ввод (пусто, пока `want` ложно или ввод не подходит). */
export function useCompanySuggestions(query: string, want: boolean): CompanySuggestion[] {
  const key = companyQueryKey(query);
  const ready = want && !off && !!key;
  const [got, setGot] = useState<{ key: string; items: CompanySuggestion[] }>({ key: "", items: [] });
  useEffect(() => {
    if (!ready || !key || cache.has(key)) return;
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/companies/suggest?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
        const json = res.ok ? ((await res.json()) as { ok?: boolean; enabled?: boolean; items?: CompanySuggestion[] }) : null;
        if (!json?.ok || !Array.isArray(json.items)) return;
        if (json.enabled === false) off = true;
        cache.set(key, json.items);
        if (cache.size > CLIENT_CACHE_MAX) cache.delete(cache.keys().next().value as string);
        if (alive) setGot({ key, items: json.items });
      } catch {
        // Нет связи — без подсказок DaData.
      }
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [ready, key, query]);
  if (!ready || !key) return [];
  return cache.get(key) ?? (got.key === key ? got.items : []);
}

const STATUS_LABEL: Partial<Record<CompanyStatus, string>> = {
  LIQUIDATING: "ликвидируется",
  LIQUIDATED: "ликвидирована",
  BANKRUPT: "банкротство",
  REORGANIZING: "реорганизация",
};

/** Строка подсказки: название, отметка состояния; мелко — ИНН, город, руководитель. */
export function CompanyOption({ c }: { c: CompanySuggestion }) {
  const status = c.status ? STATUS_LABEL[c.status] : undefined;
  return (
    <>
      <div className="flex items-baseline gap-1.5">
        <span className="truncate font-semibold">{c.name}</span>
        {status && (
          <span data-company-status={c.status} className="shrink-0 rounded-full bg-destructive-soft px-1.5 py-0.5 text-[0.6875rem] font-semibold text-destructive">
            {status}
          </span>
        )}
      </div>
      <div className="truncate text-xs text-muted-foreground">{[`ИНН ${c.inn}`, c.city, c.director].filter(Boolean).join(" · ")}</div>
    </>
  );
}

/** Подпись под подсказками DaData (условие бесплатного тарифа — указывать источник). */
export function DadataCredit() {
  return (
    <li role="presentation" data-dadata-credit className="mt-1 border-t px-2.5 pb-0.5 pt-1.5 text-[0.6875rem] text-muted-foreground">
      Подсказки: DaData
    </li>
  );
}

/**
 * Подсказки компаний DaData под полем «Компания» или «ИНН» (0.18.3): выбор
 * (клик, ↑↓ + Enter) вызывает `onPick` — форма подставляет название и ИНН.
 * Руководитель только показывается. Поле ввода — `children`: события фокуса
 * и клавиш ловятся на обёртке (Enter/Esc — до обработчиков поля).
 */
export function CompanySuggest({
  query,
  onPick,
  children,
  className,
}: {
  query: string;
  onPick: (c: CompanySuggestion) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const [focused, setFocused] = useState(false);
  // Закрыто выбором или Esc — до следующего ввода.
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(0);
  const items = useCompanySuggestions(query, focused && !closed);
  const open = focused && !closed && items.length > 0;

  function pick(c: CompanySuggestion) {
    setClosed(true);
    onPick(c);
  }

  return (
    <div
      className={cn("relative", className)}
      onFocus={() => setFocused(true)}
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
          aria-label="Компании из DaData"
          data-company-suggest
          className="absolute left-0 top-full z-50 mt-1 max-h-[17rem] w-full min-w-[18rem] overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {items.map((c, i) => (
            <li
              key={c.inn}
              role="option"
              aria-selected={i === active}
              data-company-option={c.inn}
              onMouseDown={(e) => {
                e.preventDefault(); // фокус остаётся в поле
                pick(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("cursor-pointer rounded-md px-2.5 py-1.5 text-[0.8125rem]", i === active ? "bg-surface-hover" : "")}
            >
              <CompanyOption c={c} />
            </li>
          ))}
          <DadataCredit />
        </ul>
      )}
    </div>
  );
}
