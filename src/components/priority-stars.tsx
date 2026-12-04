"use client";

import { MAX_PRIORITY } from "@/lib/constants";
import { cn } from "@/lib/utils";

const LABELS = ["Без приоритета", "Низкий приоритет", "Средний приоритет", "Высокий приоритет"];

/**
 * Приоритет лида звёздами (0–3), как в макете: залитые «★», включённые —
 * жёлтые, выключенные — бледно-серые. При наведении подсвечиваются звёзды
 * до наведённой (стили — `.stars` в globals.css). Клик по звезде задаёт
 * приоритет, повторный клик по той же звезде — сбрасывает до 0.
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
  const readOnly = !onChange || disabled;

  return (
    <div
      className={cn("stars", size === "sm" && "stars--sm", !readOnly && "stars--editable", className)}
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
            className={cn("stars__star", filled && "is-on")}
            title={n === value ? "Сбросить приоритет" : LABELS[n]}
            aria-label={n === value ? "Сбросить приоритет" : LABELS[n]}
            aria-pressed={filled}
          >
            <span aria-hidden="true">★</span>
          </button>
        );
      })}
    </div>
  );
}
