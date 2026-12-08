import { cn } from "@/lib/utils";

/**
 * Красная диагональная лента «ПРОИГРЫШ» в правом верхнем углу (0.19.1, как
 * «Архивировано» в Odoo). Родитель — `relative overflow-hidden`.
 */
export function LostRibbon({ size = "md", className }: { size?: "sm" | "md"; className?: string }) {
  const sm = size === "sm";
  return (
    <div
      aria-label="Проигрыш"
      data-lost-ribbon
      className={cn("pointer-events-none absolute right-0 top-0 z-[1] overflow-hidden", sm ? "h-[4.5rem] w-[4.5rem]" : "h-28 w-28", className)}
    >
      <div
        className={cn(
          "absolute rotate-45 bg-destructive text-center font-bold uppercase text-destructive-foreground shadow-md",
          sm
            ? "right-[-2.125rem] top-[0.875rem] w-[8rem] py-[0.125rem] text-[0.5625rem] tracking-[0.1em]"
            : "right-[-2.5rem] top-[1.375rem] w-[10.5rem] py-1 text-[0.6875rem] tracking-[0.14em]",
        )}
      >
        Проигрыш
      </div>
    </div>
  );
}

/** Маленькая красная метка «ПРОИГРЫШ» — для строк списка. */
export function LostBadge({ className }: { className?: string }) {
  return (
    <span
      data-lost-badge
      className={cn(
        "inline-flex shrink-0 items-center rounded-[0.25rem] bg-destructive px-1.5 py-[0.0625rem] text-[0.5625rem] font-bold uppercase tracking-[0.1em] text-destructive-foreground",
        className,
      )}
    >
      Проигрыш
    </span>
  );
}
