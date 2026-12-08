"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { addDadataCity, listCityOptions } from "@/actions/cities";
import { safe } from "@/lib/safe-action";
import { matchCities } from "@/lib/city-match";
import { DADATA_MIN_CHARS } from "@/lib/dadata-core";
import { cn } from "@/lib/utils";
import { cityKey } from "../../../prisma/cities-core";
import type { CityOption, DadataSuggestion } from "@/lib/types";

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

/** Город, только что добавленный из DaData, — сразу в подсказки на этой странице. */
function addLocalCity(c: CityOption) {
  if (!cities || cities.some((x) => x.id === c.id)) return;
  cities = [...cities, c];
  listeners.forEach((fn) => fn());
}

/** Справочник городов (null — ещё не загружен). */
export function useCities(): CityOption[] | null {
  return useSyncExternalStore(
    subscribe,
    () => cities,
    () => null,
  );
}

// ---------------------------------------------------------------------------
// Подсказки DaData (0.18.2): браузер спрашивает наш сервер
// (/api/cities/suggest), ключ DaData знает только сервер. Запрос — после
// паузы в наборе и не короче 3 букв; ответы запоминаются на странице.
// Сервер ответил «ключа нет» — больше не спрашиваем до перезагрузки.
// ---------------------------------------------------------------------------

const DEBOUNCE_MS = 400;
const CLIENT_CACHE_MAX = 300;
const dadataCache = new Map<string, DadataSuggestion[]>();
let dadataOff = false;

function useDadata(query: string, want: boolean): DadataSuggestion[] {
  const key = cityKey(query);
  const ready = want && !dadataOff && key.length >= DADATA_MIN_CHARS;
  const [got, setGot] = useState<{ key: string; items: DadataSuggestion[] }>({ key: "", items: [] });
  useEffect(() => {
    if (!ready || dadataCache.has(key)) return;
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/cities/suggest?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
        const json = res.ok ? ((await res.json()) as { ok?: boolean; enabled?: boolean; items?: DadataSuggestion[] }) : null;
        if (!json?.ok || !Array.isArray(json.items)) return;
        if (json.enabled === false) dadataOff = true;
        dadataCache.set(key, json.items);
        if (dadataCache.size > CLIENT_CACHE_MAX) dadataCache.delete(dadataCache.keys().next().value as string);
        if (alive) setGot({ key, items: json.items });
      } catch {
        // Нет связи — остаются подсказки своего справочника.
      }
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [ready, key, query]);
  if (!ready) return [];
  return dadataCache.get(key) ?? (got.key === key ? got.items : []);
}

type Row = { kind: "own"; city: CityOption } | { kind: "dadata"; item: DadataSuggestion };

/**
 * Подсказки городов под полем: название и регион мелко. Выбор (клик, ↑↓ +
 * Enter) вызывает `onPick`. Ввод вне справочника не запрещён — Esc
 * закрывает подсказки, Enter без подсказок сохраняет введённое. Поле ввода —
 * `children`: события фокуса и клавиш ловятся на обёртке (Enter/Esc — до
 * обработчиков поля).
 *
 * - `mode="directory"` (по умолчанию): свой справочник (0.18.0), а если в нём
 *   ничего не нашлось — подсказки DaData (0.18.2). Выбранный из DaData город
 *   сохраняется в справочник и передаётся в `onPick`, как свой.
 * - `mode="dadata"` («Добавить место»): только DaData, выбор — в
 *   `onPickDadata` (в справочник сохранит форма).
 */
export function CitySuggest({
  query,
  onPick,
  onPickDadata,
  mode = "directory",
  children,
  className,
}: {
  query: string;
  onPick: (city: CityOption) => void;
  onPickDadata?: (item: DadataSuggestion) => void;
  mode?: "directory" | "dadata";
  children: React.ReactNode;
  className?: string;
}) {
  const list = useCities();
  const [focused, setFocused] = useState(false);
  // Закрыто выбором или Esc — до следующего ввода.
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const own = useMemo(() => (mode === "directory" && list ? matchCities(list, query) : []), [mode, list, query]);
  const wantDadata = focused && !closed && (mode === "dadata" || (!!list && own.length === 0));
  const extra = useDadata(query, wantDadata);
  const rows: Row[] = [...own.map((city) => ({ kind: "own" as const, city })), ...extra.map((item) => ({ kind: "dadata" as const, item }))];
  const open = focused && !closed && rows.length > 0;

  function pick(row: Row) {
    setClosed(true);
    if (row.kind === "own") return onPick(row.city);
    if (mode === "dadata") return onPickDadata?.(row.item);
    setAdding(true);
    setError(null);
    void safe(addDadataCity)(row.item.fiasId).then((res) => {
      setAdding(false);
      if (!res.ok) return setError(res.error);
      addLocalCity(res.city);
      onPick(res.city);
    });
  }

  return (
    <div
      className={cn("relative", className)}
      onFocus={() => {
        setFocused(true);
        if (mode === "directory") loadCities();
      }}
      onBlur={() => setFocused(false)}
      onChange={() => {
        setActive(0);
        setClosed(false);
        setError(null);
      }}
      onKeyDownCapture={(e) => {
        if (!open) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const d = e.key === "ArrowDown" ? 1 : -1;
          setActive((i) => (i + d + rows.length) % rows.length);
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          pick(rows[Math.min(active, rows.length - 1)]);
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
          aria-label={mode === "dadata" ? "Подсказки DaData" : "Города из справочника"}
          data-city-suggest
          className="absolute left-0 top-full z-50 mt-1 max-h-[17rem] w-full min-w-[15rem] overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {rows.map((row, i) => {
            const own = row.kind === "own";
            const name = own ? row.city.name : row.item.name;
            const note = own ? row.city.region : [row.item.kind, row.item.region].filter(Boolean).join(" · ");
            return (
              <li
                key={own ? row.city.id : `dadata:${row.item.fiasId}`}
                role="option"
                aria-selected={i === active}
                data-city-option={own ? row.city.id : undefined}
                data-city-dadata={own ? undefined : row.item.fiasId}
                onMouseDown={(e) => {
                  e.preventDefault(); // фокус остаётся в поле
                  pick(row);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  "flex cursor-pointer items-baseline gap-2 rounded-md px-2.5 py-1.5 text-[0.8125rem]",
                  i === active ? "bg-surface-hover" : "",
                )}
              >
                <span className="shrink-0 font-semibold">{name}</span>
                {note && <span className="truncate text-xs text-muted-foreground">{note}</span>}
              </li>
            );
          })}
          {extra.length > 0 && (
            <li role="presentation" data-dadata-credit className="mt-1 border-t px-2.5 pb-0.5 pt-1.5 text-[0.6875rem] text-muted-foreground">
              Подсказки: DaData
            </li>
          )}
        </ul>
      )}
      {adding && <p className="mt-1 text-xs text-muted-foreground">Добавляем в справочник…</p>}
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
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
