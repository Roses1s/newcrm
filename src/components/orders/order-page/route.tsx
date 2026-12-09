"use client";

// Точки маршрута (0.15.0): загрузка и выгрузка — город, улица, ответственный.
// Часть страницы заявки (разбита в 0.19.9) — см. ./index.ts.

import { Fragment } from "react";
import { Plus, Trash2 } from "lucide-react";
import { MAX_STOPS_PER_KIND, STOP_LABELS, STOP_LIMITS } from "@/lib/order-stops";
import { NotInDirectory } from "@/components/cities/city-suggest";
import type { OrderDTO, OrderStopDTO, OrderStopKind } from "@/lib/types";
import { CommitInput, type FieldError, FieldErrorText, Row, type StopKey } from "./fields";
import { PillInput } from "./pills";

// ---------------------------------------------------------------------------
// Точки маршрута (0.15.0)
// ---------------------------------------------------------------------------

export function stopsOf(o: OrderDTO, kind: OrderStopKind): OrderStopDTO[] {
  return kind === "LOADING" ? o.loadingStops : o.unloadingStops;
}

/**
 * Точки загрузки или выгрузки: у каждой — город (пилюля), улица и
 * ответственный (имя и телефон одним полем). Корзина справа от города удаляет
 * точку (если она не последняя), «+ Добавить город …» — новая точка.
 */
export function StopGroup({
  kind,
  stops,
  error,
  focusStop,
  onSave,
  onAdd,
  onRemove,
}: {
  kind: OrderStopKind;
  stops: OrderStopDTO[];
  error: FieldError;
  focusStop: string | null;
  onSave: (stop: OrderStopDTO, key: StopKey, value: string, cityId?: string) => void;
  onAdd: (kind: OrderStopKind) => void;
  onRemove: (stop: OrderStopDTO) => void;
}) {
  const l = STOP_LABELS[kind];
  const many = stops.length > 1;
  const errorOf = (stop: OrderStopDTO, key: StopKey) =>
    error?.field === `stop:${stop.id}:${key}` ? error.text : null;
  const addError = error?.field === `add:${kind}` ? error.text : null;

  return (
    <>
      {stops.map((stop, i) => {
        const n = many ? ` ${i + 1}` : "";
        const cityError = errorOf(stop, "city");
        const streetError = errorOf(stop, "street");
        const contactError = errorOf(stop, "contact");
        return (
          <Fragment key={stop.id}>
            <Row label={`${l.city}${n}`} field={`${kind}-city`} stop={stop.id}>
              <div className="flex min-w-0 items-center gap-1">
                <div className="min-w-0 flex-1">
                  <PillInput
                    value={stop.city ?? ""}
                    onSave={(v, cityId) => onSave(stop, "city", v, cityId)}
                    label={`${l.city}${n}`}
                    add="Город"
                    city={{ id: stop.cityId }}
                    note={
                      stop.cityId ? (
                        stop.cityRegion && (
                          <span className="ml-2 min-w-0 truncate text-xs text-muted-foreground" data-city-region>
                            {stop.cityRegion}
                          </span>
                        )
                      ) : (
                        stop.city && <NotInDirectory className="ml-2 shrink-0" />
                      )
                    }
                    dataField={`${kind}-city`}
                    resetKey={cityError}
                    autoFocus={focusStop === stop.id}
                  />
                </div>
                {many && (
                  <button
                    type="button"
                    onClick={() => onRemove(stop)}
                    aria-label={`Удалить точку: ${l.city}${n}`}
                    title="Удалить точку"
                    data-stop-remove
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-destructive-soft hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {cityError && <FieldErrorText text={cityError} />}
            </Row>
            <Row label="Улица" field={`${kind}-street`} stop={stop.id}>
              <CommitInput
                value={stop.street ?? ""}
                onCommit={(v) => onSave(stop, "street", v)}
                resetKey={streetError}
                label={`${l.street}${n}`}
                invalid={!!streetError}
                placeholder="ул. Складская, 1"
                maxLength={STOP_LIMITS.street}
              />
              {streetError && <FieldErrorText text={streetError} />}
            </Row>
            <Row label="Ответственный" field={`${kind}-contact`} stop={stop.id}>
              <CommitInput
                value={stop.contact ?? ""}
                onCommit={(v) => onSave(stop, "contact", v)}
                resetKey={contactError}
                label={`${l.contact}${n}`}
                invalid={!!contactError}
                placeholder="Имя, телефон"
                maxLength={STOP_LIMITS.contact}
              />
              {contactError && <FieldErrorText text={contactError} />}
            </Row>
          </Fragment>
        );
      })}
      {stops.length < MAX_STOPS_PER_KIND && (
        <div className="flex flex-col border-b py-1.5 last:border-b-0" data-stop-add={kind}>
          <button
            type="button"
            onClick={() => onAdd(kind)}
            className="ml-[11.25rem] inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary-soft"
          >
            <Plus className="h-3.5 w-3.5" />
            {l.add}
          </button>
          {addError && <p className="ml-[11.25rem] px-2 text-xs font-medium text-destructive">{addError}</p>}
        </div>
      )}
    </>
  );
}
