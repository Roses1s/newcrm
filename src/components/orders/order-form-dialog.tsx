"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Eraser, History, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { createOrder } from "@/actions/orders";
import type { CarrierOption, LeadOption, OrderDTO, OrderInput, OrderStopKind, CompanySuggestion } from "@/lib/types";
import { STOP_LABELS, STOP_LIMITS } from "@/lib/order-stops";
import { ACTION_STALE, safe } from "@/lib/safe-action";
import {
  browserDraftStorage,
  clearOrderDraft,
  emptyOrderDraft,
  isEmptyOrderDraft,
  loadOrderDraft,
  orderDraftKey,
  purgeOrderDrafts,
  saveOrderDraft,
  type OrderDraftFields,
  type StopDraft,
} from "@/lib/order-draft";
import { timeKeyOf, todayKey } from "@/lib/utils";
import { CarrierSuggest } from "@/components/carriers/carrier-suggest";
import { CitySuggest, NotInDirectory, useCities } from "@/components/cities/city-suggest";
import { uniqueCity } from "@/lib/city-match";

/**
 * Форма новой заявки (0.14): номер и дата создания (с 0.15.1), загрузка и выгрузка (с 0.15.0 — город,
 * улица, ответственный и дата), перевозчик. Остальное (ещё города, груз, цены
 * и налог, водитель, комментарий) — на странице заявки.
 * - lead: создание из конкретного лида;
 * - leadOptions: создание из раздела «Заявки» с выбором лида.
 * С 0.15.6: введённое сохраняется черновиком на 5 минут (`@/lib/order-draft`),
 * есть кнопка «Очистить форму»; окно закрывается только «Отменой» или «×»
 * (клик мимо окна и Esc его не закрывают).
 */
export function OrderFormDialog(props: {
  open: boolean;
  /** Текущий пользователь — у каждого свои черновики. */
  userId: string;
  mode?: "create";
  lead?: LeadOption;
  leadOptions?: LeadOption[];
  onSaved: (order: OrderDTO) => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      open={props.open}
      onOpenChange={(o) => {
        if (!o) props.onCancel();
      }}
    >
      {props.open && (
        <OrderFormInner
          key={props.lead?.id ?? "new"}
          {...props}
        />
      )}
    </Dialog>
  );
}

function OrderFormInner({
  userId,
  lead,
  leadOptions,
  onSaved,
  onCancel,
}: {
  userId: string;
  lead?: LeadOption;
  leadOptions?: LeadOption[];
  onSaved: (order: OrderDTO) => void;
  onCancel: () => void;
}) {
  const options = useMemo(() => leadOptions ?? [], [leadOptions]);
  // Дата создания (0.15.1): по умолчанию — сегодня по времени CRM.
  const [today] = useState(todayKey);
  const draftKey = orderDraftKey(userId, lead?.id);
  const empty = useMemo(() => emptyOrderDraft(today, lead?.id), [today, lead?.id]);

  // Черновик (0.15.6): восстанавливается при открытии, если ему ≤ 5 минут.
  const [initial] = useState(() => {
    const storage = browserDraftStorage();
    if (!storage) return null;
    const now = Date.now();
    purgeOrderDrafts(storage, now);
    const d = loadOrderDraft(storage, draftKey, now);
    if (!d) return null;
    const leadId = lead ? lead.id : options.some((l) => l.id === d.fields.leadId) ? d.fields.leadId : "";
    return { fields: { ...d.fields, leadId }, savedAt: d.savedAt };
  });
  const [f, setFields] = useState<OrderDraftFields>(initial?.fields ?? empty);
  const [restoredAt, setRestoredAt] = useState<number | null>(initial?.savedAt ?? null);
  const [confirmClear, setConfirmClear] = useState(false);
  const changed = useRef(false);
  const set = <K extends keyof OrderDraftFields>(key: K) => (value: OrderDraftFields[K]) => {
    changed.current = true;
    setFields((prev) => ({ ...prev, [key]: value }));
  };
  const isEmpty = isEmptyOrderDraft(f, empty);

  // Сохраняем при каждом изменении (открытие без правок срок не продлевает).
  useEffect(() => {
    if (!changed.current) return;
    const storage = browserDraftStorage();
    if (!storage) return;
    if (isEmpty) clearOrderDraft(storage, draftKey);
    else saveOrderDraft(storage, draftKey, f, Date.now());
  }, [f, isEmpty, draftKey]);

  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pickLead = !lead;
  const selectedLead = lead ?? options.find((l) => l.id === f.leadId);
  const { number, createdAt, createdTime, loading, unloading, loadingDate, unloadingDate, carrierName, carrierInn, carrierContact, carrierEmail } = f;

  /** Выбор из справочника (0.17.2): название, ИНН, контакт, e-mail — их можно поправить. */
  function pickCarrier(c: CarrierOption) {
    changed.current = true;
    setFields((prev) => ({
      ...prev,
      carrierName: c.name,
      carrierInn: c.inn ?? "",
      carrierContact: c.contact ?? "",
      carrierEmail: c.email ?? "",
    }));
  }

  /** Компания из DaData (0.18.3): название и ИНН; контакт и e-mail — как введены. */
  function pickCompany(c: CompanySuggestion) {
    changed.current = true;
    setFields((prev) => ({ ...prev, carrierName: c.name, carrierInn: c.inn }));
  }

  function clearForm() {
    const storage = browserDraftStorage();
    if (storage) clearOrderDraft(storage, draftKey);
    changed.current = false;
    setFields(empty);
    setRestoredAt(null);
    setConfirmClear(false);
    setError(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!selectedLead) {
      setError("Выберите лида, для которого создаётся заявка");
      return;
    }
    const num = number.trim().replace(/^№\s*/, "");
    if (num && !/^\d{1,9}$/.test(num)) {
      setError("Номер заявки — целое число (или оставьте пустым)");
      return;
    }
    if (createdAt && createdAt > today) {
      setError("Дата создания не может быть позже сегодняшней");
      return;
    }
    if (createdTime && !createdAt) {
      setError("Укажите дату создания");
      return;
    }
    if (createdTime && `${createdAt} ${createdTime}` > `${todayKey()} ${timeKeyOf(new Date())}`) {
      setError("Дата и время заявки не могут быть позже текущего момента");
      return;
    }
    const inn = carrierInn.replace(/\s/g, "");
    if (inn && !/^(\d{10}|\d{12})$/.test(inn)) {
      setError("ИНН перевозчика — 10 или 12 цифр");
      return;
    }

    const email = carrierEmail.trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Некорректный e-mail перевозчика");
      return;
    }

    if (!loading.city.trim()) {
      setError("Укажите город загрузки");
      return;
    }
    if (!unloading.city.trim()) {
      setError("Укажите город выгрузки");
      return;
    }

    const payload: OrderInput = {
      number: num ? Number(num) : null,
      createdAt: createdAt || null,
      createdTime: createdTime || null,
      status: "NEW",
      loadingStops: [loading],
      unloadingStops: [unloading],
      loadingDate: loadingDate || null,
      unloadingDate: unloadingDate || null,
      cargo: null,
      weightTons: null,
      volumeM3: null,
      vehicleType: null,
      clientRate: null,
      carrierRate: null,
      carrierName,
      carrierInn: inn || null,
      carrierContact,
      carrierEmail: email || null,
      driverName: null,
      driverPhone: null,
      vehiclePlate: null,
      comment: null,
    };

    startTransition(async () => {
      const res = await safe(createOrder)(selectedLead.id, payload);
      if (res.ok) {
        const storage = browserDraftStorage();
        if (storage) clearOrderDraft(storage, draftKey);
        changed.current = false;
        onSaved(res.order);
      } else {
        setError(res.error === ACTION_STALE ? `${ACTION_STALE} Введённые данные сохранятся.` : res.error);
      }
    });
  }

  return (
    <DialogContent
      className="max-h-[92vh] max-w-2xl overflow-y-auto"
      // Закрыть — только «Отмена» или «×» (0.15.6; с 0.16.4 так у всех окон, см. ui/dialog.tsx).
      data-order-dialog
    >
      <DialogHeader>
        <DialogTitle>Новая заявка</DialogTitle>
        <DialogDescription>
          {selectedLead
            ? `Клиент: ${selectedLead.company}. Груз, цены и водителя можно указать на странице заявки.`
            : "Заявка создаётся из лида — выберите его в списке"}
        </DialogDescription>
      </DialogHeader>

      {restoredAt !== null && (
        <p
          className="flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-[0.8125rem] text-primary"
          data-order-draft-restored
        >
          <History className="h-4 w-4 shrink-0" />
          Восстановлен черновик от {new Date(restoredAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
        </p>
      )}

      <form onSubmit={submit} className="space-y-5" data-order-form>
        {pickLead && (
          <Field label="Лид (клиент)" required>
            <NativeSelect value={f.leadId} onChange={(e) => set("leadId")(e.target.value)} required autoFocus>
              <option value="">— выберите лида —</option>
              {options.map((l) => (
                <option key={l.id} value={l.id}>
                  {`${l.company}${l.contactName ? ` · ${l.contactName}` : ""} · ${l.managerName}`}
                </option>
              ))}
            </NativeSelect>
            {options.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Нет доступных лидов — сначала создайте лида на доске «Лиды».
              </p>
            )}
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Номер заявки">
            <Input
              value={number}
              onChange={(e) => set("number")(e.target.value)}
              inputMode="numeric"
              maxLength={10}
              placeholder="Пусто — следующий по порядку"
              autoFocus={!pickLead}
            />
          </Field>
          <Field label="Дата создания">
            <div className="flex gap-2">
              <Input
                type="date"
                value={createdAt}
                max={today}
                onChange={(e) => set("createdAt")(e.target.value)}
                aria-label="Дата создания"
              />
              {/* Время (0.19.14): пусто — текущее; время CRM (Челябинск). */}
              <Input
                type="time"
                value={createdTime}
                onChange={(e) => set("createdTime")(e.target.value)}
                aria-label="Время заявки"
                title="Пусто — текущее время"
                className="w-[7.5rem] shrink-0"
              />
            </div>
          </Field>
        </div>

        <Section title="Загрузка">
          <StopFields kind="LOADING" value={loading} onChange={set("loading")} />
          <Field label="Дата загрузки">
            <Input type="date" value={loadingDate} onChange={(e) => set("loadingDate")(e.target.value)} />
          </Field>
        </Section>

        <Section title="Выгрузка">
          <StopFields kind="UNLOADING" value={unloading} onChange={set("unloading")} />
          <Field label="Дата выгрузки">
            <Input
              type="date"
              value={unloadingDate}
              min={loadingDate || undefined}
              onChange={(e) => set("unloadingDate")(e.target.value)}
            />
          </Field>
        </Section>

        <Section title="Перевозчик">
          <Field label="Перевозчик" className="sm:col-span-2">
            <CarrierSuggest query={carrierName} onPick={pickCarrier} onPickCompany={pickCompany}>
              <Input
                value={carrierName}
                onChange={(e) => set("carrierName")(e.target.value)}
                autoComplete="off"
                aria-label="Перевозчик"
                placeholder="Название или ИНН — подсказки из справочника и DaData"
              />
            </CarrierSuggest>
          </Field>
          <Field label="ИНН перевозчика">
            <CarrierSuggest query={carrierInn} onPick={pickCarrier} onPickCompany={pickCompany}>
              <Input
                value={carrierInn}
                onChange={(e) => set("carrierInn")(e.target.value)}
                autoComplete="off"
                inputMode="numeric"
                maxLength={14}
                aria-label="ИНН перевозчика"
                placeholder="10 или 12 цифр"
              />
            </CarrierSuggest>
          </Field>
          <Field label="Контакт перевозчика">
            <Input
              value={carrierContact}
              onChange={(e) => set("carrierContact")(e.target.value)}
              maxLength={300}
              placeholder="Имя, телефон"
            />
          </Field>
          <Field label="E-mail перевозчика" className="sm:col-span-2">
            <Input
              type="email"
              inputMode="email"
              value={carrierEmail}
              onChange={(e) => set("carrierEmail")(e.target.value)}
              maxLength={254}
              placeholder="mail@company.ru"
              aria-label="E-mail перевозчика"
            />
          </Field>
        </Section>

        {error && <p className="text-sm font-medium text-destructive">{error}</p>}

        <DialogFooter className="gap-2 sm:space-x-0">
          {confirmClear ? (
            <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] sm:mr-auto" data-order-clear-confirm>
              <span className="font-medium">Очистить все поля?</span>
              <Button type="button" variant="destructive" size="sm" onClick={clearForm} data-order-clear-yes>
                Да
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmClear(false)}>
                Нет
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              disabled={isEmpty || pending}
              onClick={() => setConfirmClear(true)}
              className="text-muted-foreground sm:mr-auto"
              data-order-clear
            >
              <Eraser className="h-4 w-4" />
              Очистить форму
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onCancel}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Создать заявку
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/**
 * Город*, улица и ответственный одной точки (загрузки или выгрузки). Город —
 * с подсказками справочника (0.18.0): выбор запоминает город справочника,
 * ввод вручную — допустим, с отметкой «не из справочника».
 */
function StopFields({
  kind,
  value,
  onChange,
}: {
  kind: OrderStopKind;
  value: StopDraft;
  onChange: (v: StopDraft) => void;
}) {
  const l = STOP_LABELS[kind];
  const cities = useCities();
  const set = (key: keyof StopDraft) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [key]: e.target.value });
  // Отметка — только когда справочник загружен и сервер сам город не свяжет.
  const manual = !!cities && !!value.city.trim() && !value.cityId && !uniqueCity(cities, value.city);
  return (
    <>
      <Field label="Город" required>
        <CitySuggest query={value.city} onPick={(c) => onChange({ ...value, city: c.name, cityId: c.id })}>
          <Input
            value={value.city}
            // Новый ввод — город справочника не выбран (сервер свяжет сам, если название однозначное).
            onChange={(e) => onChange({ ...value, city: e.target.value, cityId: "" })}
            required
            maxLength={STOP_LIMITS.city}
            aria-label={l.city}
            placeholder={kind === "LOADING" ? "Москва" : "Казань"}
            autoComplete="off"
            data-city-input={kind}
          />
        </CitySuggest>
        {manual && <NotInDirectory className="block" />}
      </Field>
      <Field label="Улица">
        <Input
          value={value.street}
          onChange={set("street")}
          maxLength={STOP_LIMITS.street}
          aria-label={l.street}
          placeholder={kind === "LOADING" ? "ул. Складская, 1" : "ул. Промышленная, 5"}
        />
      </Field>
      <Field label="Ответственный" className="sm:col-span-2">
        <Input
          value={value.contact}
          onChange={set("contact")}
          maxLength={STOP_LIMITS.contact}
          aria-label={l.contact}
          placeholder="Имя, телефон"
        />
      </Field>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-semibold">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Field({
  label,
  required,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      {children}
    </div>
  );
}
