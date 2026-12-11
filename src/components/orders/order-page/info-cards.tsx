"use client";

// Карточки с полями заявки: маршрут, груз и транспорт, исполнитель, позиции.
// Сохранение — по одному полю (0.14.5), ошибка — у этого поля.
// Часть страницы заявки (разбита в 0.19.9) — см. ./index.ts.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addOrderStop, deleteOrderStop, setOrderCreatedAt, updateOrder, updateOrderStop } from "@/actions/orders";
import { VEHICLE_TYPES } from "@/lib/constants";
import { parseNumberInput } from "@/lib/order-filters";
import { safe } from "@/lib/safe-action";
import { trackSave } from "@/lib/save-state";
import { dayKeyOf, timeKeyOf, todayKey } from "@/lib/utils";
import type { CarrierOption, CompanySuggestion, OrderDTO, OrderPatch, OrderStopDTO, OrderStopKind, VatRate } from "@/lib/types";
import { CARRIER_PICK_FIELDS, CarrierFieldRow } from "./carrier";
import { CommitInput, DATE_FIELDS, type ErrorKey, type Field, type FieldError, FieldErrorText, NUMBER_FIELDS, Row, Section, type StopKey, TextRow, type VatField, shown } from "./fields";
import { OrderItemsBlock } from "./items";
import { PillRow } from "./pills";
import { StopGroup, stopsOf } from "./route";

// ---------------------------------------------------------------------------
// Карточки с полями
// ---------------------------------------------------------------------------

export function OrderInfoCards({ order }: { order: OrderDTO }) {
  const router = useRouter();
  const [saved, setSaved] = useState(order);
  const [error, setError] = useState<FieldError>(null);
  const [pending, startTransition] = useTransition();

  // Данные страницы обновились (router.refresh) — подтягиваем.
  useEffect(() => setSaved(order), [order]);

  function save(field: Field, raw: string) {
    const isNum = NUMBER_FIELDS.includes(field);
    const isDate = DATE_FIELDS.includes(field);
    const value = isDate ? raw : raw.trim();
    if (value === shown(saved, field)) {
      if (error?.field === field) setError(null);
      return;
    }
    // На сервер уходит только это поле (0.14.5) — остальные не перетираются.
    if (isNum) {
      const n = parseNumberInput(value);
      if (n !== null && (Number.isNaN(n) || n < 0)) {
        setError({ field, text: "Укажите неотрицательное число" });
        return;
      }
      submit(field, { [field]: n });
    } else {
      submit(field, { [field]: value || null });
    }
  }

  function saveVat(field: VatField, value: VatRate) {
    if (saved[field] === value) return;
    const prev = saved;
    setSaved({ ...saved, [field]: value }); // сразу пересчитываем «без налога»
    submit(field, { [field]: value }, prev);
  }

  function saveTrailer(has: boolean) {
    if (saved.hasTrailer === has) return;
    const prev = saved;
    // Номер прицепа не трогаем (0.14.3): без отметки он просто скрыт.
    setSaved({ ...saved, hasTrailer: has });
    submit("hasTrailer", { hasTrailer: has }, prev);
  }

  /** Выбор из справочника перевозчиков (0.17.2): четыре поля одним сохранением. */
  function pickCarrier(c: CarrierOption) {
    const patch = { carrierName: c.name, carrierInn: c.inn, carrierContact: c.contact, carrierEmail: c.email };
    if (CARRIER_PICK_FIELDS.every((f) => (saved[f] ?? null) === patch[f])) return;
    const prev = saved;
    setSaved({ ...saved, ...patch }); // поля сразу показывают выбранное
    submit("carrierName", patch, prev);
  }

  /** Компания из DaData (0.18.3): название и ИНН одним сохранением; контакт и e-mail не трогаем. */
  function pickCompany(c: CompanySuggestion) {
    if (saved.carrierName === c.name && saved.carrierInn === c.inn) return;
    const prev = saved;
    const patch = { carrierName: c.name, carrierInn: c.inn };
    setSaved({ ...saved, ...patch });
    submit("carrierName", patch, prev);
  }

  function submit(field: ErrorKey, patch: OrderPatch, rollback?: OrderDTO) {
    run(field, () => updateOrder(saved.id, patch), rollback);
  }

  /** Вызов действия заявки: ответ — свежая заявка; ошибка — у поля `field`. */
  function run(
    field: ErrorKey,
    call: () => Promise<Awaited<ReturnType<typeof updateOrder>>>,
    rollback?: OrderDTO,
    onDone?: (order: OrderDTO) => void,
  ) {
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(call)());
      if (!res.ok || !("order" in res) || !res.order) {
        if (rollback) setSaved(rollback);
        setError({ field, text: ("error" in res && res.error) || "Не удалось сохранить" });
        return;
      }
      setSaved(res.order);
      onDone?.(res.order);
      router.refresh();
    });
  }

  // ---- Точки маршрута (0.15.0) ----
  const [focusStop, setFocusStop] = useState<string | null>(null);

  /**
   * Правка поля точки. Город, выбранный из подсказок, приходит с `cityId`
   * (0.18.0); введённый вручную — без него (сервер сам свяжет со
   * справочником, если название однозначное).
   */
  function saveStop(stop: OrderStopDTO, key: StopKey, raw: string, cityId?: string) {
    const value = raw.trim();
    const errKey: ErrorKey = `stop:${stop.id}:${key}`;
    if (value === (stop[key] ?? "") && (cityId === undefined || cityId === stop.cityId)) {
      if (error?.field === errKey) setError(null);
      return;
    }
    const patch = key === "city" && cityId !== undefined ? { city: value || null, cityId } : { [key]: value || null };
    run(errKey, () => updateOrderStop(stop.id, patch));
  }

  function addStop(kind: OrderStopKind) {
    const before = new Set(stopsOf(saved, kind).map((x) => x.id));
    run(`add:${kind}`, () => addOrderStop(saved.id, kind), undefined, (o) => {
      // Новая точка — сразу фокус в поле города.
      setFocusStop(stopsOf(o, kind).find((x) => !before.has(x.id))?.id ?? null);
    });
  }

  function removeStop(stop: OrderStopDTO) {
    run(`stop:${stop.id}:city`, () => deleteOrderStop(stop.id));
  }

  // ---- Дата заявки (0.15.2): та же дата создания, что и в шапке ----
  // «Сегодня» — только в браузере (сервер может быть уже в других сутках).
  const [today, setToday] = useState<string | undefined>(undefined);
  useEffect(() => setToday(todayKey()), []);

  function saveCreatedAt(day: string) {
    if (day === dayKeyOf(saved.createdAt)) {
      if (error?.field === "createdAt") setError(null);
      return;
    }
    if (!day) {
      setError({ field: "createdAt", text: "Укажите дату создания" });
      return;
    }
    run("createdAt", () => setOrderCreatedAt(saved.id, day));
  }

  // Время «Даты заявки» (0.19.14): ЧЧ:ММ по времени CRM, не позже текущего момента.
  function saveCreatedTime(time: string) {
    if (time === timeKeyOf(saved.createdAt)) {
      if (error?.field === "createdAt") setError(null);
      return;
    }
    if (!time) {
      setError({ field: "createdAt", text: "Укажите время заявки" });
      return;
    }
    const day = dayKeyOf(saved.createdAt);
    if (`${day} ${time}` > `${todayKey()} ${timeKeyOf(new Date())}`) {
      setError({ field: "createdAt", text: "Дата и время заявки не могут быть позже текущего момента" });
      return;
    }
    run("createdAt", () => setOrderCreatedAt(saved.id, day, time));
  }

  const common = { order: saved, onSave: save, error };
  const stopProps = { error, focusStop, onSave: saveStop, onAdd: addStop, onRemove: removeStop };

  return (
    <div className="flex flex-col gap-4" data-order-info>
      <Section title="Маршрут" sub="Откуда, куда и когда" pending={pending}>
        <Row label="Дата заявки" field="createdAt">
          <div className="flex gap-2">
            <CommitInput
              value={dayKeyOf(saved.createdAt)}
              onCommit={saveCreatedAt}
              resetKey={error}
              label="Дата заявки"
              invalid={error?.field === "createdAt"}
              type="date"
              max={today}
              maxLength={10}
            />
            <CommitInput
              value={timeKeyOf(saved.createdAt)}
              onCommit={saveCreatedTime}
              resetKey={error}
              label="Время заявки"
              invalid={error?.field === "createdAt"}
              type="time"
              maxLength={5}
            />
          </div>
          {error?.field === "createdAt" && <FieldErrorText text={error.text} />}
        </Row>
        <StopGroup {...stopProps} kind="LOADING" stops={saved.loadingStops} />
        <TextRow {...common} field="loadingDate" label="Дата загрузки" type="date" />
        <StopGroup {...stopProps} kind="UNLOADING" stops={saved.unloadingStops} />
        <TextRow {...common} field="unloadingDate" label="Дата выгрузки" type="date" />
      </Section>

      <Section title="Груз и транспорт">
        <TextRow {...common} field="cargo" label="Груз" placeholder="Что везём" />
        <TextRow {...common} field="weightTons" label="Вес, т" inputMode="decimal" mono placeholder="0" />
        <TextRow {...common} field="volumeM3" label="Объём, м³" inputMode="decimal" mono placeholder="0" />
        <PillRow {...common} field="vehicleType" label="Тип кузова" add="Тип кузова" suggestions={VEHICLE_TYPES} />
      </Section>

      <Section title="Исполнитель">
        <CarrierFieldRow {...common} onPick={pickCarrier} onPickCompany={pickCompany} field="carrierName" label="Перевозчик" placeholder="ООО «Перевозчик»" />
        <CarrierFieldRow {...common} onPick={pickCarrier} onPickCompany={pickCompany} field="carrierInn" label="ИНН перевозчика" placeholder="10 или 12 цифр" />
        <TextRow {...common} field="carrierContact" label="Контакт перевозчика" placeholder="Имя, телефон" />
        <TextRow {...common} field="carrierEmail" label="E-mail перевозчика" type="email" inputMode="email" placeholder="mail@company.ru" />
        <TextRow {...common} field="driverName" label="Водитель" placeholder="Фамилия Имя" />
        <TextRow {...common} field="driverPhone" label="Телефон водителя" type="tel" inputMode="tel" mono placeholder="+7 900 000-00-00" />
        <TextRow {...common} field="vehiclePlate" label="Госномер" mono placeholder="А123ВС 777" />
        <Row label="Прицеп" field="hasTrailer">
          <label className="inline-flex w-fit cursor-pointer items-center gap-2 px-2 text-[0.8125rem] font-semibold">
            <input
              type="checkbox"
              checked={saved.hasTrailer}
              onChange={(e) => saveTrailer(e.target.checked)}
              data-order-trailer
              className="h-4 w-4 cursor-pointer rounded accent-[hsl(var(--primary))]"
            />
            Есть прицеп
          </label>
          {error?.field === "hasTrailer" && <p className="px-2 pt-0.5 text-xs font-medium text-destructive">{error.text}</p>}
        </Row>
        {/* Строка номера появляется только с отметкой «Есть прицеп» (0.14.2). */}
        {saved.hasTrailer && (
          <TextRow {...common} field="trailerPlate" label="Номер прицепа" mono placeholder="АА 1234 77" />
        )}
      </Section>

      <OrderItemsBlock {...common} onVat={saveVat} />
    </div>
  );
}
