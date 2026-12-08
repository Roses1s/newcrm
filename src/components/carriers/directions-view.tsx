"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Route } from "lucide-react";
import { VAT_RATES } from "@/lib/constants";
import { buildDirections, searchWords, tripMatches } from "@/lib/carrier-trips";
import { cn, formatDateShort, formatMoney } from "@/lib/utils";
import { useBoardSearch } from "@/components/board-search";
import type { CarrierTrip, DirectionRow, VatRate } from "@/lib/types";

const VAT_LABEL = Object.fromEntries(VAT_RATES.map((v) => [v.value, v.label])) as Record<VatRate, string>;

const TH = "px-3.5 py-3 font-semibold";
const THEAD = "border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3";

/** Ставка как в заявке: «85 000» и налог; ниже — без налога. */
function RateCell({ trip }: { trip: CarrierTrip }) {
  return (
    <div className="flex flex-col">
      <span data-rate className="font-semibold">
        {formatMoney(trip.rate)} <span className="text-xs font-normal text-muted-foreground">{VAT_LABEL[trip.vat]}</span>
      </span>
      <span data-rate-net className="text-xs text-muted-foreground">
        без НДС {formatMoney(trip.rateNet)}
      </span>
    </div>
  );
}

function RangeCell({ row }: { row: DirectionRow }) {
  const one = (a: number, b: number) => (a === b ? formatMoney(a) : `${formatMoney(a)} – ${formatMoney(b)}`);
  return (
    <div className="flex flex-col">
      <span data-range className="font-semibold">
        {one(row.minRate, row.maxRate)}
      </span>
      <span data-range-net className="text-xs text-muted-foreground">
        без НДС {one(row.minNet, row.maxNet)}
      </span>
    </div>
  );
}

/** Маршрут; у городов справочника регион — подсказка при наведении (0.18.0). */
function RouteText({
  from,
  to,
  via,
  fromRegion,
  toRegion,
}: {
  from: string;
  to: string;
  via?: string[];
  fromRegion?: string | null;
  toRegion?: string | null;
}) {
  return (
    <span>
      <span className="font-semibold" title={fromRegion ?? undefined} data-region={fromRegion ?? undefined}>
        {from}
      </span>
      <span className="px-1 text-muted-foreground">→</span>
      <span className="font-semibold" title={toRegion ?? undefined} data-region={toRegion ?? undefined}>
        {to}
      </span>
      {via && via.length > 0 && <span className="block text-xs text-muted-foreground">через {via.join(", ")}</span>}
    </span>
  );
}

function weight(t: CarrierTrip): string {
  return t.weightTons == null ? "—" : `${String(t.weightTons).replace(".", ",")} т`;
}

/**
 * Рейсы (0.17.3): дата, перевозчик (ссылка на карточку), маршрут, кузов, вес,
 * ставка с налогом и без. Номер чужой заявки — без ссылки (её не открыть).
 */
export function TripsTable({ trips, showCarrier = true, showRoute = true }: { trips: CarrierTrip[]; showCarrier?: boolean; showRoute?: boolean }) {
  return (
    <table className="w-full text-[0.8125rem] tabular-nums" data-trips>
      <thead className={THEAD}>
        <tr>
          <th className={TH}>Дата</th>
          {showCarrier && <th className={TH}>Перевозчик</th>}
          {showRoute && <th className={TH}>Маршрут</th>}
          <th className={TH}>Кузов</th>
          <th className={cn(TH, "text-right")}>Вес</th>
          <th className={cn(TH, "text-right")}>Ставка перевозчика</th>
          <th className={TH}>Заявка</th>
        </tr>
      </thead>
      <tbody>
        {trips.map((t) => (
          <tr key={t.orderId} data-trip={t.number} className="border-b last:border-0">
            <td className="px-3.5 py-2.5 whitespace-nowrap">{formatDateShort(t.createdAt)}</td>
            {showCarrier && (
              <td className="max-w-[16rem] px-3.5 py-2.5">
                {t.carrierId ? (
                  <Link href={`/carriers/${t.carrierId}`} className="font-semibold hover:text-primary hover:underline">
                    {t.carrierName}
                  </Link>
                ) : (
                  <span className="font-semibold" title="Перевозчика нет в справочнике">
                    {t.carrierName}
                  </span>
                )}
              </td>
            )}
            {showRoute && (
              <td className="px-3.5 py-2.5">
                <RouteText from={t.from} to={t.to} via={t.via} fromRegion={t.fromRegion} toRegion={t.toRegion} />
              </td>
            )}
            <td className="px-3.5 py-2.5">{t.vehicleType ?? <span className="text-muted-foreground">—</span>}</td>
            <td className="px-3.5 py-2.5 text-right whitespace-nowrap">{weight(t)}</td>
            <td className="px-3.5 py-2.5 text-right">
              <RateCell trip={t} />
            </td>
            <td className="px-3.5 py-2.5 whitespace-nowrap">
              {t.canOpen ? (
                <Link href={`/orders/${t.number}`} className="font-mono text-xs hover:text-primary hover:underline">
                  №{t.number}
                </Link>
              ) : (
                <span className="font-mono text-xs text-muted-foreground" title="Заявка другого менеджера">
                  №{t.number}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Таблица направлений (0.17.3): Направление · Рейсов · [Перевозчиков] ·
 * Последняя ставка · Мин–макс · Последний рейс. Клик по строке раскрывает рейсы.
 */
export function DirectionsTable({ rows, showCarriers = true }: { rows: DirectionRow[]; showCarriers?: boolean }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const cols = showCarriers ? 6 : 5;
  return (
    <div className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm" data-directions>
      <table className="w-full min-w-[46rem] text-[0.8125rem] tabular-nums">
        <thead className={THEAD}>
          <tr>
            <th className={TH}>Направление</th>
            <th className={cn(TH, "text-center")}>Рейсов</th>
            {showCarriers && <th className={cn(TH, "text-center")}>Перевозчиков</th>}
            <th className={cn(TH, "text-right")}>Последняя ставка</th>
            <th className={cn(TH, "text-right")}>Мин – макс</th>
            <th className={TH}>Последний рейс</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isOpen = open.has(r.key);
            return (
              <Fragment key={r.key}>
                <tr
                  data-direction={r.key}
                  onClick={() => toggle(r.key)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggle(r.key);
                    }
                  }}
                  tabIndex={0}
                  aria-expanded={isOpen}
                  className="cursor-pointer border-b last:border-0 hover:bg-surface-hover focus:bg-surface-hover focus:outline-none"
                >
                  <td className="px-3.5 py-2.5">
                    <span className="inline-flex items-start gap-1.5">
                      {isOpen ? (
                        <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      ) : (
                        <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      )}
                      <RouteText from={r.from} to={r.to} fromRegion={r.fromRegion} toRegion={r.toRegion} />
                    </span>
                  </td>
                  <td data-d-trips className="px-3.5 py-2.5 text-center">
                    {r.trips.length}
                  </td>
                  {showCarriers && (
                    <td data-d-carriers className="px-3.5 py-2.5 text-center">
                      {r.carrierCount}
                    </td>
                  )}
                  <td data-d-last className="px-3.5 py-2.5 text-right">
                    <RateCell trip={r.last} />
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <RangeCell row={r} />
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    {formatDateShort(r.last.createdAt)}
                    {showCarriers && <span className="block max-w-[14rem] truncate text-xs text-muted-foreground">{r.last.carrierName}</span>}
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-b bg-surface-2/40 last:border-0" data-direction-trips={r.key}>
                    <td colSpan={cols} className="px-3.5 py-2">
                      <div className="overflow-x-auto rounded-lg border bg-card">
                        <TripsTable trips={r.trips} showCarrier={showCarriers} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={cols} className="px-3.5 py-8 text-center text-muted-foreground">
                Ничего не найдено
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Вкладка «Направления» раздела «Перевозчики» (0.17.3): кто откуда и куда
 * ездил и почём — по всем заявкам с перевозчиком и ставкой. Поиск в шапке
 * отбирает рейсы (город, перевозчик, кузов, №), направления строятся по ним.
 */
export function DirectionsView({ trips, header }: { trips: CarrierTrip[]; header: React.ReactNode }) {
  const { query } = useBoardSearch();
  const rows = useMemo(() => {
    const words = searchWords(query);
    return buildDirections(trips.filter((t) => tripMatches(t, words)));
  }, [trips, query]);
  return (
    <div className="flex flex-col gap-4">
      {header}
      {trips.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[0.875rem] border bg-card px-6 py-12 text-center text-sm text-muted-foreground shadow-sm">
          <Route className="h-6 w-6" />
          Направлений пока нет — они появятся из заявок, где указаны перевозчик и его ставка
        </div>
      ) : (
        <DirectionsTable rows={rows} />
      )}
      <p className="text-xs text-muted-foreground">
        По всем заявкам, где указаны перевозчик и его ставка, за всё время. Направление — первый город загрузки →
        последний город выгрузки (остальные — «через»). «г. Москва» и «москва» — один город. Ставка — как в заявке (с
        налогом), ниже — без НДС; мин и макс без НДС считаются отдельно. Клик по строке — рейсы.
      </p>
    </div>
  );
}
