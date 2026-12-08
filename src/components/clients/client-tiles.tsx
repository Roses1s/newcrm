"use client";

import type { ReactNode } from "react";
import { Lock, Phone } from "lucide-react";
import { stageDot } from "@/lib/constants";
import { cn, formatDateShort, formatMoney } from "@/lib/utils";
import type { ClientRow } from "@/lib/types";
import { CompanyLogo } from "@/components/leads/company-logo";
import { Hidden, LOCK_TITLE } from "@/components/clients/clients-table";

/**
 * «Клиенты» — вид «Плитки» (0.16.1, вид по умолчанию). Карточки в стиле
 * карточек лидов: компания, контакт, ИНН, этап, телефон, заявки, оборот,
 * маржа, последняя заявка и менеджер. Число плиток в ряду зависит от ширины.
 * Чужой клиент — приглушён, с замком: только название, логотип, этап и
 * менеджер (остального сервер не присылает), не открывается.
 */
export function ClientTiles({ clients, onOpen }: { clients: ClientRow[]; onOpen: (c: ClientRow) => void }) {
  return (
    <div
      data-client-tiles
      className="grid grid-cols-[repeat(auto-fill,minmax(16.5rem,1fr))] gap-3"
    >
      {clients.map((c) => (
        <ClientTile key={c.id} client={c} onOpen={onOpen} />
      ))}
    </div>
  );
}

function ClientTile({ client: c, onOpen }: { client: ClientRow; onOpen: (c: ClientRow) => void }) {
  const locked = !c.canOpen;
  const active = c.activeOrdersCount ?? 0;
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
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-[0.8125rem] border px-3.5 pb-3 pt-[0.8125rem] text-[0.8125rem] tabular-nums shadow-xs",
        locked
          ? "cursor-not-allowed bg-muted/20 text-muted-foreground"
          : "cursor-pointer bg-card text-card-foreground transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-px hover:border-primary/25 hover:shadow-md focus-visible:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
      )}
    >
      {/* Компания и контакт */}
      <div className="flex min-w-0 items-start gap-2.5">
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
          <div className="mt-0.5 truncate text-[0.71875rem] text-ink-3">
            {locked ? <Hidden /> : c.contactName || "—"}
          </div>
        </div>
      </div>

      {/* ИНН и этап */}
      <div className="flex flex-col gap-1 text-xs">
        <div className="text-muted-foreground" data-client-inn>
          ИНН <span className={cn("font-mono", !locked && c.inn && "text-foreground")}>{locked ? <Hidden /> : c.inn || "—"}</span>
        </div>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${stageDot(c.stage.color)}`} />
          <span className="truncate">{c.stage.name}</span>
        </span>
      </div>

      {/* Телефон */}
      <div className="flex items-center gap-1.5 border-t pt-2.5 text-xs" data-client-phone>
        <Phone className="h-[0.8125rem] w-[0.8125rem] shrink-0 text-ink-3" strokeWidth={2} aria-hidden />
        {locked ? <Hidden /> : <span className="truncate">{c.phone}</span>}
      </div>

      {/* Цифры */}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
        <Stat label="Заявок">
          {locked ? <Hidden /> : <span className="font-semibold" data-client-orders>{c.ordersCount}</span>}
        </Stat>
        <Stat label="В работе">
          {locked ? (
            <Hidden />
          ) : (
            <span
              data-client-active
              className={cn(
                active > 0
                  ? "rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-ink"
                  : "text-muted-foreground",
              )}
            >
              {active}
            </span>
          )}
        </Stat>
        <Stat label="Оборот">
          {locked ? <Hidden /> : <span className="whitespace-nowrap font-mono" data-client-turnover>{formatMoney(c.turnover ?? 0)} ₽</span>}
        </Stat>
        <Stat label="Маржа">
          {locked ? (
            <Hidden />
          ) : (
            <span
              data-client-margin
              className={cn("whitespace-nowrap font-mono font-semibold", (c.margin ?? 0) < 0 ? "text-destructive" : "text-money")}
            >
              {formatMoney(c.margin ?? 0)} ₽
            </span>
          )}
        </Stat>
      </dl>

      {/* Последняя заявка и менеджер — прижаты к низу плитки */}
      <div className="mt-auto flex items-center justify-between gap-2 border-t pt-2.5 text-[0.71875rem] text-muted-foreground">
        <span className="whitespace-nowrap" title="Последняя заявка">
          {locked ? <Hidden /> : c.lastOrderAt ? `Заявка ${formatDateShort(c.lastOrderAt)}` : "Заявок нет"}
        </span>
        <span className="truncate" title="Менеджер">{c.manager.name}</span>
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.65625rem] font-semibold uppercase tracking-[0.07em] text-ink-3">{label}</dt>
      <dd className="mt-0.5 truncate">{children}</dd>
    </div>
  );
}
