"use client";

import { Lock, Phone } from "lucide-react";
import { cn, formatDateShort } from "@/lib/utils";
import type { ClientRow } from "@/lib/types";
import { CompanyLogo } from "@/components/leads/company-logo";
import { TagChip } from "@/components/tag-chip";
import { LOCK_TITLE } from "@/components/clients/clients-table";
import { LostRibbon } from "@/components/refusal/lost-ribbon";

/**
 * «Клиенты» — вид «Плитки» (0.16.1, вид по умолчанию). Карточки в стиле
 * карточек лидов: компания, контактное лицо, ИНН, теги, телефон, последняя
 * заявка и менеджер (0.16.2: без этапа и сумм — они в виде «Список»).
 * Число плиток в ряду зависит от ширины.
 * Чужой клиент — приглушён, с замком, не открывается: контакт, ИНН, теги,
 * телефон и дата последней заявки видны (0.16.2–0.16.3), чтобы не завести дубль.
 * Клиент в отказе (0.19.1) — с красной лентой «ПРОИГРЫШ», менеджер «—»,
 * открывается у всех (только чтение, «Взять себе»).
 */
export function ClientTiles({ clients, onOpen }: { clients: ClientRow[]; onOpen: (c: ClientRow) => void }) {
  return (
    <div
      data-client-tiles
      className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3"
    >
      {clients.map((c) => (
        <ClientTile key={c.id} client={c} onOpen={onOpen} />
      ))}
    </div>
  );
}

function ClientTile({ client: c, onOpen }: { client: ClientRow; onOpen: (c: ClientRow) => void }) {
  const locked = !c.canOpen;
  return (
    <div
      data-client-tile={c.id}
      role={locked ? undefined : "link"}
      tabIndex={locked ? undefined : 0}
      onClick={locked ? undefined : () => onOpen(c)}
      onKeyDown={
        locked
          ? undefined
          : (e) => {
              if (e.key === "Enter") onOpen(c);
            }
      }
      title={locked ? LOCK_TITLE : undefined}
      aria-disabled={locked || undefined}
      data-client-refused={c.refusal ? "" : undefined}
      className={cn(
        "relative flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-[0.8125rem] border px-3.5 pb-3 pt-[0.8125rem] text-[0.8125rem] shadow-xs",
        locked
          ? "cursor-not-allowed bg-muted/20 text-muted-foreground"
          : "cursor-pointer bg-card text-card-foreground transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-px hover:border-primary/25 hover:shadow-md focus-visible:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
      )}
    >
      {/* Отказ (0.19.1): лента «ПРОИГРЫШ», причина — в подсказке. */}
      {c.refusal && (
        <span title={`Отказ: ${c.refusal.reason}`}>
          <LostRibbon size="sm" />
        </span>
      )}
      {/* Компания и контактное лицо (контакт виден всем) */}
      <div className={cn("flex min-w-0 items-start gap-2.5", c.refusal && "pr-9")}>
        {c.logoUrl ? (
          <CompanyLogo url={c.logoUrl} className="h-9 w-9" />
        ) : (
          <span
            aria-hidden
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[0.875rem] font-bold",
              locked ? "bg-secondary text-muted-foreground" : "bg-primary-soft text-primary-ink",
            )}
          >
            {c.company.trim().charAt(0).toUpperCase() || "?"}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div
            className={cn("flex items-start gap-1.5 leading-[1.35] tracking-[-0.01em]", !locked && "font-[650]")}
            title={c.company}
          >
            {locked && <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-label={LOCK_TITLE} />}
            <span className="line-clamp-2 break-words">{c.company}</span>
          </div>
          <div className="mt-0.5 truncate text-[0.71875rem] text-ink-3" data-client-contact title={c.contactName ?? undefined}>
            {c.contactName || "—"}
          </div>
        </div>
      </div>

      {/* ИНН (виден всем) */}
      <div className="text-xs text-muted-foreground" data-client-inn>
        ИНН <span className={cn("font-mono tabular-nums", c.inn && !locked && "text-foreground")}>{c.inn || "—"}</span>
      </div>

      {/* Теги (видны всем; у чужого клиента — теги его менеджера, только просмотр) */}
      {c.tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1" data-client-tags>
          {c.tags.map((t) => (
            <TagChip key={t.id} tag={t} size="md" />
          ))}
        </div>
      )}

      {/* Телефон — виден всем (0.16.3) */}
      <div className="flex items-center gap-1.5 border-t pt-2.5 text-xs" data-client-phone>
        <Phone className="h-[0.8125rem] w-[0.8125rem] shrink-0 text-ink-3" strokeWidth={2} aria-hidden />
        <span className="truncate">{c.phone || "—"}</span>
      </div>

      {/* Последняя заявка и менеджер — прижаты к низу плитки */}
      <div className="mt-auto flex items-center justify-between gap-2 border-t pt-2.5 text-[0.71875rem] text-muted-foreground">
        <span className="whitespace-nowrap" title="Последняя заявка">
          {c.lastOrderAt ? `Заявка ${formatDateShort(c.lastOrderAt)}` : "Заявок нет"}
        </span>
        <span className="truncate" title={c.refusal ? `Отказ: ${c.refusal.reason}` : "Менеджер"}>{c.manager?.name ?? "—"}</span>
      </div>
    </div>
  );
}
