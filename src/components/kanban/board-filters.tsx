"use client";

import { useEffect, useRef } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { hasActiveFilters, type LeadFilters, EMPTY_FILTERS } from "@/lib/lead-filters";

export function BoardFilters({
  filters,
  onChange,
  shown,
  total,
}: {
  filters: LeadFilters;
  onChange: (filters: LeadFilters) => void;
  shown: number;
  total: number;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const active = hasActiveFilters(filters);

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
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={searchRef}
          value={filters.query}
          onChange={(e) => onChange({ ...filters, query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Escape") onChange({ ...filters, query: "" });
          }}
          placeholder="Поиск: компания, телефон, маршрут…"
          aria-label="Поиск лидов"
          className="pl-8 pr-8"
        />
        {filters.query && (
          <button
            type="button"
            onClick={() => onChange({ ...filters, query: "" })}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label="Очистить поиск"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <span className="text-sm text-muted-foreground">Сумма, ₽:</span>
        <Input
          value={filters.amountFrom}
          onChange={(e) => onChange({ ...filters, amountFrom: e.target.value })}
          inputMode="numeric"
          placeholder="от"
          aria-label="Сумма сделки от"
          className="w-24"
        />
        <span className="text-muted-foreground">—</span>
        <Input
          value={filters.amountTo}
          onChange={(e) => onChange({ ...filters, amountTo: e.target.value })}
          inputMode="numeric"
          placeholder="до"
          aria-label="Сумма сделки до"
          className="w-24"
        />
      </div>

      {active && (
        <>
          <Button variant="ghost" size="sm" onClick={() => onChange(EMPTY_FILTERS)}>
            <X className="h-4 w-4" />
            Сбросить
          </Button>
          <span className="text-sm text-muted-foreground">
            Найдено: <span className="font-medium text-foreground">{shown}</span> из {total}
          </span>
        </>
      )}
    </div>
  );
}
