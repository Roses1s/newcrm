"use client";

// Позиции заказа / Прочая информация (0.13.1): цены, налоги, маржа, комментарий.
// Часть страницы заявки (разбита в 0.19.9) — см. ./index.ts.

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { VAT_RATES } from "@/lib/constants";
import { orderMargin, withoutVat } from "@/lib/order-money";
import { cn, formatMoney } from "@/lib/utils";
import type { OrderDTO, VatRate } from "@/lib/types";
import { type Field, type FieldError, TextRow, type VatField, shown, useCommitInput } from "./fields";

// ---------------------------------------------------------------------------
// Позиции заказа / Прочая информация (0.13.1)
// ---------------------------------------------------------------------------

/** Название единственной позиции заявки. */
export const ORDER_PRODUCT = "Транспортно-экспедиционное обслуживание";

type Tab = "items" | "other";

export function OrderItemsBlock({
  order,
  onSave,
  onVat,
  error,
}: {
  order: OrderDTO;
  onSave: (field: Field, value: string) => void;
  onVat: (field: VatField, value: VatRate) => void;
  error: FieldError;
}) {
  const [tab, setTab] = useState<Tab>("items");
  const margin = orderMargin(order);
  const itemsError = error && ["clientRate", "carrierRate", "clientVat", "carrierVat"].includes(error.field) ? error : null;
  const tabs: { id: Tab; label: string }[] = [
    { id: "items", label: "Позиции заказа" },
    { id: "other", label: "Прочая информация" },
  ];

  return (
    <Card className="overflow-hidden" data-order-section="Позиции заказа">
      <div role="tablist" aria-label="Позиции и прочая информация" className="flex gap-1 border-b px-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`order-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`order-panel-${t.id}`}
            data-order-tab={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "relative -mb-px border-b-2 px-2.5 pb-2.5 pt-3 text-[0.8125rem] font-semibold transition-colors",
              tab === t.id
                ? "border-primary text-foreground"
                : "border-transparent text-ink-3 hover:text-muted-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id="order-panel-items" role="tabpanel" aria-labelledby="order-tab-items" hidden={tab !== "items"} data-order-items>
        <div className="p-3">
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[46rem] border-collapse text-[0.8125rem]">
              <thead className="bg-surface-2 text-[0.65625rem] font-semibold uppercase tracking-[0.06em] text-ink-3">
                <tr>
                  <th rowSpan={2} className="border-b border-r px-3.5 py-2 text-left font-semibold">
                    Продукт
                  </th>
                  <th colSpan={3} className="border-b border-r px-3.5 py-2.5 text-left font-semibold">
                    Заказчик
                  </th>
                  <th colSpan={3} className="border-b px-3.5 py-2.5 text-left font-semibold">
                    Перевозчик
                  </th>
                </tr>
                <tr>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Цена</th>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Налог</th>
                  <th className="border-b border-r px-3.5 py-2.5 text-right font-semibold">Налог исключён</th>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Цена</th>
                  <th className="border-b px-3.5 py-2.5 text-left font-semibold">Налог</th>
                  <th className="border-b px-3.5 py-2.5 text-right font-semibold">Налог исключён</th>
                </tr>
              </thead>
              <tbody>
                <tr className="align-middle">
                  <td className="border-r px-3.5 py-3 font-semibold leading-snug">{ORDER_PRODUCT}</td>
                  <PriceCells order={order} side="client" onSave={onSave} onVat={onVat} error={error} />
                  <PriceCells order={order} side="carrier" onSave={onSave} onVat={onVat} error={error} last />
                </tr>
              </tbody>
            </table>
          </div>
          {itemsError && <p className="px-2 pt-3 text-xs font-medium text-destructive">{itemsError.text}</p>}
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-2 pt-2">
            <span className="text-[0.8125rem] text-ink-3">Маржа</span>
            <span
              data-order-margin
              className={cn(
                "font-mono text-base font-bold tabular-nums",
                margin == null ? "text-ink-4" : margin < 0 ? "text-destructive" : "text-money",
              )}
            >
              {margin == null ? "—" : `${margin < 0 ? "−" : "+"} ${formatMoney(Math.abs(margin))} ₽`}
            </span>
          </div>
        </div>
      </div>

      <div id="order-panel-other" role="tabpanel" aria-labelledby="order-tab-other" hidden={tab !== "other"} data-order-other>
        <div className="flex flex-col px-5 py-2">
          <TextRow order={order} onSave={onSave} error={error} field="comment" label="Комментарий" multiline placeholder="Особые условия, контакты на складе…" />
        </div>
      </div>
    </Card>
  );
}

/** Цена, налог и сумма без налога для заказчика или перевозчика. */
function PriceCells({
  order,
  side,
  onSave,
  onVat,
  error,
  last,
}: {
  order: OrderDTO;
  side: "client" | "carrier";
  onSave: (field: Field, value: string) => void;
  onVat: (field: VatField, value: VatRate) => void;
  error: FieldError;
  last?: boolean;
}) {
  const priceField: Field = side === "client" ? "clientRate" : "carrierRate";
  const vatField: VatField = side === "client" ? "clientVat" : "carrierVat";
  const who = side === "client" ? "заказчика" : "перевозчика";
  const price = useCommitInput(shown(order, priceField), (v) => onSave(priceField, v), error);
  const net = withoutVat(order[priceField] as number | null, order[vatField]);
  const invalid = error?.field === priceField;

  return (
    <>
      <td className="px-3.5 py-3">
        <input
          {...price}
          aria-label={`Цена ${who}`}
          aria-invalid={invalid || undefined}
          inputMode="decimal"
          placeholder="0"
          maxLength={20}
          data-order-price={side}
          className={cn(
            "h-[2.125rem] w-[8.5rem] rounded-lg border bg-surface-2 px-2.5 font-mono text-[0.8125rem] font-semibold tabular-nums transition-[border-color,box-shadow] placeholder:font-normal placeholder:text-ink-4 hover:border-ink-4 focus:border-primary focus:bg-card focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none",
            invalid && "border-destructive/60 bg-destructive-soft",
          )}
        />
      </td>
      <td className="px-3.5 py-3">
        <div className="relative w-fit">
          <select
            value={order[vatField]}
            onChange={(e) => onVat(vatField, e.target.value as VatRate)}
            aria-label={`Налог ${who}`}
            data-order-vat={side}
            className="h-[2.125rem] cursor-pointer appearance-none rounded-lg border bg-surface-2 pl-2.5 pr-8 text-[0.8125rem] font-semibold transition-[border-color,box-shadow] hover:border-ink-4 focus:border-primary focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none"
          >
            {VAT_RATES.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        </div>
      </td>
      <td
        className={cn("whitespace-nowrap px-3.5 py-3 text-right font-mono text-xs tabular-nums text-muted-foreground", !last && "border-r")}
        data-order-net={side}
      >
        {net == null ? "—" : `${formatMoney(Math.round(net))} ₽`}
      </td>
    </>
  );
}
