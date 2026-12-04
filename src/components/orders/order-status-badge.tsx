import { getOrderStatusMeta } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/lib/types";

export function OrderStatusBadge({
  status,
  className,
}: {
  status: OrderStatus;
  className?: string;
}) {
  const meta = getOrderStatusMeta(status);
  return (
    <span
      className={cn(
        "inline-flex h-[1.625rem] items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold",
        meta.badge,
        className,
      )}
    >
      <span className="h-[0.3125rem] w-[0.3125rem] shrink-0 rounded-full bg-current" aria-hidden />
      {meta.label}
    </span>
  );
}
