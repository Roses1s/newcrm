"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, UserRound, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ManagerOption } from "@/lib/types";

// ---------------------------------------------------------------------------
// Общее состояние поиска: поле в шапке ↔ канбан-доска
// ---------------------------------------------------------------------------

interface BoardSearchState {
  query: string;
  setQuery: (value: string) => void;
  /** Перейти на страницу, сохранив запрос (иначе при смене страницы поиск сбрасывается). */
  goWithQuery: (path: string) => void;
  /** Менеджеры для перехода «на доску по имени» (только у админа, иначе пусто). */
  managers: ManagerOption[];
}

const BoardSearchContext = createContext<BoardSearchState | null>(null);

export function BoardSearchProvider({
  managers,
  children,
}: {
  managers: ManagerOption[];
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const router = useRouter();
  const pathname = usePathname();
  const carry = useRef(false);

  // Новая страница — новый поиск (запрос с доски не фильтрует «Заявки» и т.п.).
  useEffect(() => {
    if (carry.current) carry.current = false;
    else setQuery("");
  }, [pathname]);

  const value = useMemo(
    () => ({
      query,
      setQuery,
      managers,
      goWithQuery: (path: string) => {
        carry.current = true;
        router.push(path);
      },
    }),
    [query, managers, router],
  );
  return <BoardSearchContext.Provider value={value}>{children}</BoardSearchContext.Provider>;
}

export function useBoardSearch(): BoardSearchState {
  const ctx = useContext(BoardSearchContext);
  if (!ctx) throw new Error("useBoardSearch: нет BoardSearchProvider");
  return ctx;
}

/** Доска лидов. */
export const BOARD_PATH = "/leads";

/**
 * Что ищет поле в шапке на текущей странице (0.14 — поиск на всех страницах).
 * На страницах без своего списка Enter ведёт на доску «Лиды» с запросом.
 */
export function searchTarget(pathname: string): { label: string; placeholder: string; local: boolean } {
  if (pathname === BOARD_PATH) return { label: "Поиск лидов", placeholder: "Поиск", local: true };
  if (pathname === "/orders") {
    return { label: "Поиск заявок", placeholder: "Поиск: №, клиент, перевозчик, адрес…", local: true };
  }
  if (pathname === "/analytics") {
    return { label: "Поиск месяцев", placeholder: "Поиск: месяц, год…", local: true };
  }
  if (pathname === "/calls") {
    return { label: "Поиск звонков", placeholder: "Поиск: компания, контакт, телефон…", local: true };
  }
  if (pathname === "/carriers") {
    // Вкладки «Перевозчики» и «Направления» (0.17.3) — одна подсказка на обе.
    return { label: "Поиск перевозчиков и направлений", placeholder: "Поиск: перевозчик, ИНН, город…", local: true };
  }
  if (pathname.startsWith("/carriers/")) {
    return { label: "Поиск рейсов", placeholder: "Поиск рейсов: город, кузов, №…", local: true };
  }
  if (pathname === "/cities") {
    return { label: "Поиск городов", placeholder: "Поиск: город, регион, написание…", local: true };
  }
  if (pathname === "/clients") {
    return { label: "Поиск клиентов", placeholder: "Поиск: компания, ИНН, телефон…", local: true };
  }
  return { label: "Поиск лидов", placeholder: "Поиск лидов — Enter", local: false };
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}

/** Менеджеры, подходящие под запрос: все слова запроса встречаются в ФИО. */
export function matchManagers(managers: ManagerOption[], query: string): ManagerOption[] {
  const q = normalize(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  return managers.filter((m) => {
    const name = normalize(m.name);
    return words.every((w) => name.includes(w));
  });
}

// ---------------------------------------------------------------------------
// Поле поиска в шапке (на всех страницах, 0.14)
// ---------------------------------------------------------------------------

export function HeaderBoardSearch({ className }: { className?: string }) {
  const { query, setQuery, managers, goWithQuery } = useBoardSearch();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentBoard = pathname === BOARD_PATH ? searchParams.get("manager") : null;
  const target = searchTarget(pathname);

  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState(0);

  const suggestions = useMemo(
    () => matchManagers(managers, query).filter((m) => m.id !== currentBoard),
    [managers, query, currentBoard],
  );
  const open = focused && suggestions.length > 0;

  function openBoard(manager: ManagerOption) {
    setQuery("");
    setFocused(false);
    inputRef.current?.blur();
    router.push(`${BOARD_PATH}?manager=${encodeURIComponent(manager.id)}`);
  }

  // Точное совпадение ФИО — сразу открываем доску (с небольшой паузой,
  // чтобы не перескочить, пока имя ещё допечатывается).
  useEffect(() => {
    const q = normalize(query);
    if (!q) return;
    const exact = managers.filter((m) => normalize(m.name) === q);
    if (exact.length !== 1 || exact[0].id === currentBoard) return;
    const timer = window.setTimeout(() => openBoard(exact[0]), 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, managers, currentBoard]);

  useEffect(() => setHighlight(0), [query]);

  // «/» — быстрый переход к поиску (если фокус не в поле ввода).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
      <Input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setQuery("");
            return;
          }
          // Страница без своего списка — ищем на доске «Лиды».
          if (e.key === "Enter" && !open && !target.local && query.trim()) {
            e.preventDefault();
            goWithQuery(BOARD_PATH);
            return;
          }
          if (!open) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlight((h) => (h + 1) % suggestions.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            openBoard(suggestions[Math.min(highlight, suggestions.length - 1)]);
          }
        }}
        placeholder={target.placeholder}
        aria-label={target.label}
        role="combobox"
        aria-expanded={open}
        aria-controls="board-search-suggestions"
        autoComplete="off"
        className="h-10 rounded-full bg-card pl-10 pr-9 shadow-xs"
      />
      {query && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQuery("");
            inputRef.current?.focus();
          }}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-3 hover:text-foreground"
          aria-label="Очистить поиск"
        >
          <X className="h-4 w-4" />
        </button>
      )}

      {open && (
        <ul
          id="board-search-suggestions"
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border bg-popover p-1 text-[0.8125rem] text-popover-foreground shadow-lg"
        >
          {suggestions.slice(0, 8).map((m, i) => (
            <li key={m.id} role="option" aria-selected={i === highlight}>
              <button
                type="button"
                // Не даём полю потерять фокус до клика.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => openBoard(m)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left",
                  i === highlight && "bg-primary-soft text-primary-ink",
                )}
              >
                <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  Доска менеджера: <span className="font-medium">{m.name}</span>
                  {!m.isActive && (
                    <span className="text-muted-foreground"> (отключён)</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
