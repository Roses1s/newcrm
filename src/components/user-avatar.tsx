// Аватар сотрудника в стиле макета: квадрат 4px, градиент, белые инициалы.
import { cn } from "@/lib/utils";

export function getInitials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return letters || "?";
}

const SIZES = {
  sm: "h-6 w-6 text-[9px]",
  md: "h-[30px] w-[30px] text-[10.5px]",
  lg: "h-9 w-9 text-xs",
  xl: "h-14 w-14 text-[17px]",
} as const;

export function UserAvatar({
  name,
  src,
  size = "md",
  muted = false,
  className,
  title,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  /** Системные события без автора — серый аватар. */
  muted?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-[4px] font-extrabold leading-none text-white",
        muted ? "bg-ink-3" : "bg-[linear-gradient(135deg,#7563ea,#9e83f7)]",
        SIZES[size],
        className,
      )}
      title={title}
      aria-hidden={title ? undefined : true}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        getInitials(name)
      )}
    </span>
  );
}
