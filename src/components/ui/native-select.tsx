import * as React from "react";
import { cn } from "@/lib/utils";

/** Нативный <select> в стиле shadcn/ui Input. */
const NativeSelect = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "h-10 w-full cursor-pointer rounded-xl border border-border bg-card px-3 text-[0.84375rem] text-foreground transition-[border-color,box-shadow] duration-150 hover:border-line-strong focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[0.1875rem] focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
