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
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        meta.badge,
        className,
      )}
    >
      {meta.label}
    </span>
  );
}
