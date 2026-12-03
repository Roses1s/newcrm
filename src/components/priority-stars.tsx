"use client";

import { Star } from "lucide-react";
import { MAX_PRIORITY } from "@/lib/constants";
import { cn } from "@/lib/utils";

const LABELS = ["Без приоритета", "Низкий приоритет", "Средний приоритет", "Высокий приоритет"];

/**
 * Приоритет лида звёздами (0–3). Клик по звезде задаёт приоритет,
 * повторный клик по той же звезде — сбрасывает до 0.
 * Клики не всплывают (карточка на доске не открывается).
 */
export function PriorityStars({
  value,
  onChange,
  size = "sm",
  disabled,
  className,
}: {
  value: number;
  onChange?: (next: number) => void;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}) {
  const icon = size === "md" ? "h-5 w-5" : "h-4 w-4";
  const readOnly = !onChange || disabled;

  return (
    <div
      className={cn("inline-flex items-center", className)}
      role="group"
      aria-label={`Приоритет: ${LABELS[value] ?? value}`}
      data-priority={value}
      // Не начинаем перетаскивание карточки со звёзд.
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {Array.from({ length: MAX_PRIORITY }, (_, i) => {
        const n = i + 1;
        const filled = n <= value;
        return (
          <button
            key={n}
            type="button"
            disabled={readOnly}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onChange?.(n === value ? 0 : n);
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className={cn(
              "rounded p-0.5 transition-colors",
              readOnly ? "cursor-default" : "hover:scale-110",
            )}
            title={n === value ? "Сбросить приоритет" : LABELS[n]}
            aria-label={n === value ? "Сбросить приоритет" : LABELS[n]}
            aria-pressed={filled}
          >
            <Star
              className={cn(
                icon,
                filled
                  ? "fill-amber-400 text-amber-400"
                  : "fill-transparent text-muted-foreground/60",
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
