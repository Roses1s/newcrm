import { tagHex } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { TagDTO } from "@/lib/types";

/** Пилюля тега: пастельный фон и насыщенный текст того же тона (обе темы). */
export function TagChip({
  tag,
  size = "sm",
  className,
  children,
}: {
  tag: Pick<TagDTO, "name" | "color">;
  size?: "sm" | "md";
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <span
      className={cn("tag-chip", size === "md" ? "tag-chip-md" : "tag-chip-sm", className)}
      style={{ "--tag": tagHex(tag.color) } as React.CSSProperties}
      title={tag.name}
      data-tag={tag.name}
    >
      <span className="tag-chip-name">{tag.name}</span>
      {children}
    </span>
  );
}
