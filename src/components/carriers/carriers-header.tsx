import Link from "next/link";
import { List, Route } from "lucide-react";
import { cn } from "@/lib/utils";

/** Вкладка со списком перевозчиков (0.19.4): `/carriers` — «Направления». */
export const CARRIERS_LIST_HREF = "/carriers?view=list";

/**
 * Заголовок раздела «Перевозчики» с переключателем вкладок (0.17.3):
 * «Направления» (`/carriers`, по умолчанию с 0.19.4) и «Перевозчики»
 * (`/carriers?view=list`).
 */
export function CarriersHeader({ active, action }: { active: "list" | "directions"; action?: React.ReactNode }) {
  const tabs = [
    { value: "directions" as const, label: "Направления", href: "/carriers", icon: Route },
    { value: "list" as const, label: "Перевозчики", href: CARRIERS_LIST_HREF, icon: List },
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Перевозчики</h1>
        <p className="text-sm text-muted-foreground">
          {active === "list"
            ? "Общий справочник: новый перевозчик добавляется сам при сохранении заявки"
            : "Кто откуда и куда ездил и за какую ставку — по заявкам"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <nav
          aria-label="Вкладки раздела «Перевозчики»"
          data-carriers-tabs
          className="inline-flex h-[2.125rem] items-center gap-0.5 rounded-full border bg-card p-0.5 shadow-xs"
        >
          {tabs.map((t) => {
            const on = t.value === active;
            const Icon = t.icon;
            return (
              <Link
                key={t.value}
                href={t.href}
                aria-current={on ? "page" : undefined}
                data-carriers-tab={t.value}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-full px-3 text-[0.78125rem] font-semibold transition-colors",
                  on ? "bg-primary-soft text-primary-ink" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {t.label}
              </Link>
            );
          })}
        </nav>
        {action}
      </div>
    </div>
  );
}
