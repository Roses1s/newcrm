import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Соседние записи для кнопок «‹ 3 из 10 ›» (лиды — 0.12, заявки — 0.15.5). */
export interface RecordPagerData {
  index: number;
  total: number;
  prev: { href: string; label: string } | null;
  next: { href: string; label: string } | null;
}

/** Подписи кнопок: «Предыдущий лид» / «Предыдущая заявка» и т. п. */
export interface RecordPagerTexts {
  group: string;
  prev: string;
  next: string;
  first: string;
  last: string;
}

export const LEAD_PAGER_TEXTS: RecordPagerTexts = {
  group: "Соседние лиды",
  prev: "Предыдущий лид",
  next: "Следующий лид",
  first: "Это первый лид",
  last: "Это последний лид",
};

export const ORDER_PAGER_TEXTS: RecordPagerTexts = {
  group: "Соседние заявки",
  prev: "Предыдущая заявка",
  next: "Следующая заявка",
  first: "Это первая заявка",
  last: "Это последняя заявка",
};

/** «‹ 3 из 10 ›» в шапке страницы лида или заявки. */
export function RecordPager({
  pager,
  texts,
  ...data
}: {
  pager: RecordPagerData;
  texts: RecordPagerTexts;
} & { [key: `data-${string}`]: boolean | string | undefined }) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={texts.group} {...data}>
      <PagerButton to={pager.prev} dir="prev" texts={texts} />
      <span className="whitespace-nowrap font-mono text-[0.71875rem] tabular-nums text-muted-foreground">
        {pager.index + 1} из {pager.total}
      </span>
      <PagerButton to={pager.next} dir="next" texts={texts} />
    </div>
  );
}

function PagerButton({
  to,
  dir,
  texts,
}: {
  to: { href: string; label: string } | null;
  dir: "prev" | "next";
  texts: RecordPagerTexts;
}) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  const cls =
    "grid h-9 w-9 place-items-center rounded-full border bg-card text-muted-foreground shadow-xs transition-colors";
  if (!to) {
    return (
      <span className={cn(cls, "opacity-40")} aria-disabled title={dir === "prev" ? texts.first : texts.last}>
        <Icon className="h-4 w-4" />
      </span>
    );
  }
  const label = `${dir === "prev" ? texts.prev : texts.next}: ${to.label}`;
  return (
    <Link href={to.href} className={cn(cls, "hover:border-primary/40 hover:text-primary")} title={label} aria-label={label} data-pager={dir}>
      <Icon className="h-4 w-4" />
    </Link>
  );
}

/** Соседи записи `index` в упорядоченном списке. */
export function pagerAround<T>(
  list: T[],
  index: number,
  link: (item: T) => { href: string; label: string },
): RecordPagerData | null {
  if (index < 0) return null;
  const at = (i: number) => (list[i] === undefined ? null : link(list[i]));
  return { index, total: list.length, prev: at(index - 1), next: at(index + 1) };
}
