"use client";

import { useMemo } from "react";
import { AlarmClock, Flame, PhoneCall, Users, type LucideIcon } from "lucide-react";
import type { LeadDTO } from "@/lib/types";
import { todayKey } from "@/lib/utils";

type Tile = {
  label: string;
  value: number;
  foot: string;
  /** Цвет плитки (полоса сверху и значок). */
  color: string;
  icon: LucideIcon;
};

function plural(n: number, forms: [string, string, string]): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
  return forms[2];
}

/**
 * Плитки-показатели над доской (как в макете). Считаются из уже загруженных
 * лидов доски — без запросов к серверу.
 */
export function BoardKpi({ leads, stagesCount }: { leads: LeadDTO[]; stagesCount: number }) {
  const tiles = useMemo<Tile[]>(() => {
    const today = todayKey();
    const total = leads.length;
    const hot = leads.filter((l) => l.priority >= 3).length;
    const callToday = leads.filter((l) => l.nextCallDate === today).length;
    const overdue = leads.filter((l) => l.nextCallDate !== null && l.nextCallDate < today).length;
    return [
      {
        label: "Лидов в работе",
        value: total,
        foot: `${stagesCount} ${plural(stagesCount, ["этап", "этапа", "этапов"])} на доске`,
        color: "#7c5cfc",
        icon: Users,
      },
      {
        label: "Горячие (★★★)",
        value: hot,
        foot: "высокий приоритет",
        color: "#f97316",
        icon: Flame,
      },
      {
        label: "Звонок сегодня",
        value: callToday,
        foot: callToday ? "запланировано на сегодня" : "на сегодня звонков нет",
        color: "#3b82f6",
        icon: PhoneCall,
      },
      {
        label: "Просрочено",
        value: overdue,
        foot: overdue ? "дата звонка прошла" : "всё по плану",
        color: "#e5484d",
        icon: AlarmClock,
      },
    ];
  }, [leads, stagesCount]);

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-board-kpi>
      {tiles.map((t) => {
        const Icon = t.icon;
        return (
          <div
            key={t.label}
            className="relative flex flex-col gap-1 overflow-hidden rounded-[0.875rem] border bg-card px-4 pb-3 pt-3.5 shadow-xs"
          >
            <span className="absolute inset-x-0 top-0 h-[0.1875rem]" style={{ background: t.color }} aria-hidden />
            <div className="flex items-start justify-between gap-2">
              <span className="text-[0.625rem] font-semibold uppercase tracking-[0.08em] text-ink-3">
                {t.label}
              </span>
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-[0.625rem]"
                style={{ background: `color-mix(in srgb, ${t.color} 12%, transparent)`, color: t.color }}
                aria-hidden
              >
                <Icon className="h-[1.0625rem] w-[1.0625rem]" strokeWidth={1.9} />
              </span>
            </div>
            <span className="-mt-1 text-[1.6875rem] font-bold leading-none tracking-[-0.03em] tabular-nums">
              {t.value}
            </span>
            <span className="truncate text-[0.71875rem] text-muted-foreground">{t.foot}</span>
          </div>
        );
      })}
    </div>
  );
}
