"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CheckCircle2, X } from "lucide-react";

/**
 * Уведомление «Лид передан» на доске — после того как менеджер передал свой
 * лид другому (сам лид у него больше не открывается). Параметры убираются из
 * адреса, чтобы уведомление не появлялось при обновлении страницы.
 */
export function TransferNotice({ company, to }: { company: string; to?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(true);

  useEffect(() => {
    router.replace(pathname, { scroll: false });
    const t = window.setTimeout(() => setOpen(false), 8000);
    return () => window.clearTimeout(t);
    // Только при показе.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!open) return null;
  return (
    <div
      role="status"
      data-transfer-notice
      className="fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2.5rem)] items-center gap-2.5 rounded-xl border bg-card px-4 py-3 text-[0.8125rem] font-medium shadow-lg"
    >
      <CheckCircle2 className="h-4 w-4 shrink-0 text-money" />
      <span className="min-w-0">
        Лид передан: <span className="font-semibold">{company}</span>
        {to && <span className="text-ink-3"> → {to}</span>}
      </span>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="rounded-md p-0.5 text-ink-3 hover:bg-surface-2 hover:text-foreground"
        aria-label="Закрыть"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
