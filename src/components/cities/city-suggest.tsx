"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { listCityOptions } from "@/actions/cities";
import { safe } from "@/lib/safe-action";
import { matchCities } from "@/lib/city-match";
import { cn } from "@/lib/utils";
import type { CityOption } from "@/lib/types";

// ---------------------------------------------------------------------------
// Справочник городов в браузере: загружается один раз при первом фокусе
// любого поля города и общий для всех полей страницы. Через 5 минут
// загружается заново (справочник могут пополнить другие пользователи).
// ---------------------------------------------------------------------------

const TTL_MS = 5 * 60 * 1000;
let cities: CityOption[] | null = null;
let loadedAt = 0;
let loading = false;
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Загрузить справочник (если ещё не загружен или устарел). */
export function loadCities() {
  if (loading || (cities && Date.now() - loadedAt < TTL_MS)) return;
  loading = true;
  void safe(listCityOptions)().then((res) => {
    loading = false;
    if (!res.ok) return;
    cities = res.cities;
    loadedAt = Date.now();
    listeners.forEach((fn) => fn());
  });
}

/** Справочник городов (null — ещё не загружен). */
export function useCities(): CityOption[] | null {
  return useSyncExternalStore(
    subscribe,
    () => cities,
    () => null,
  );
}

/**
 * Подсказки из справочника городов (0.18.0) под полем города: название и
 * регион мелко. Выбор (клик, ↑↓ + Enter) вызывает `onPick`. Ввод вне
 * справочника не запрещён — Esc закрывает подсказки, Enter без подсказок
 * сохраняет введённое. Поле ввода — `children`: события фокуса и клавиш
 * ловятся на обёртке (Enter/Esc — до обработчиков поля).
 */
export function CitySuggest({
  query,
  onPick,
  children,
  className,
}: {
  query: string;
  onPick: (city: CityOption) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const list = useCities();
  const [focused, setFocused] = useState(false);
  // Закрыто выбором или Esc — до следующего ввода.
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(0);

  const items = useMemo(() => (list ? matchCities(list, query) : []), [list, query]);
  const open = focused && items.length > 0 && !closed;

  function pick(c: CityOption) {
    setClosed(true);
    onPick(c);
  }

  return (
    <div
      className={cn("relative", className)}
      onFocus={() => {
        setFocused(true);
        loadCities();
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
          aria-label="Города из справочника"
          data-city-suggest
          className="absolute left-0 top-full z-50 mt-1 max-h-[17rem] w-full min-w-[15rem] overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {items.map((c, i) => (
            <li
              key={c.id}
              role="option"
              aria-selected={i === active}
              data-city-option={c.id}
              onMouseDown={(e) => {
                e.preventDefault(); // фокус остаётся в поле
                pick(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-baseline gap-2 rounded-md px-2.5 py-1.5 text-[0.8125rem]",
                i === active ? "bg-surface-hover" : "",
              )}
            >
              <span className="shrink-0 font-semibold">{c.name}</span>
              {c.region && <span className="truncate text-xs text-muted-foreground">{c.region}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Отметка под полем: город введён вручную и не найден в справочнике. */
export function NotInDirectory({ className }: { className?: string }) {
  return (
    <span
      className={cn("text-xs font-medium text-muted-foreground", className)}
      title="Города нет в справочнике — выберите из подсказок, если он там есть"
      data-city-manual
    >
      не из справочника
    </span>
  );
}
