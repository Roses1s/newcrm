"use client";

import { useMemo, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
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
import { ORDER_STATUSES, VEHICLE_TYPES } from "@/lib/constants";
import { parseNumberInput, splitRoute } from "@/lib/order-filters";
import { formatMoney } from "@/lib/utils";
import { createOrder, updateOrder } from "@/actions/orders";
import type { LeadOption, OrderDTO, OrderInput, OrderStatus } from "@/lib/types";
import { safe } from "@/lib/safe-action";

/**
 * Форма заявки.
 * - create + lead: создание из конкретного лида (поля маршрута/груза заполняются из лида);
 * - create + leadOptions: создание из раздела «Заявки» с выбором лида;
 * - edit + order: редактирование.
 */
export function OrderFormDialog(props: {
  open: boolean;
  mode: "create" | "edit";
  order?: OrderDTO;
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
          key={`${props.mode}-${props.order?.id ?? props.lead?.id ?? "new"}`}
          {...props}
        />
      )}
    </Dialog>
  );
}

function str(value: number | null | undefined): string {
  return value == null ? "" : String(value);
}

function OrderFormInner({
  mode,
  order,
  lead,
  leadOptions,
  onSaved,
  onCancel,
}: {
  mode: "create" | "edit";
  order?: OrderDTO;
  lead?: LeadOption;
  leadOptions?: LeadOption[];
  onSaved: (order: OrderDTO) => void;
  onCancel: () => void;
}) {
  const options = useMemo(() => leadOptions ?? [], [leadOptions]);
  const [leadId, setLeadId] = useState(lead?.id ?? "");
  const initialRoute = splitRoute(lead?.route);

  const [status, setStatus] = useState<OrderStatus>(order?.status ?? "NEW");
  const [loadingAddress, setLoadingAddress] = useState(
    order?.loadingAddress ?? initialRoute.from,
  );
  const [unloadingAddress, setUnloadingAddress] = useState(
    order?.unloadingAddress ?? initialRoute.to,
  );
  const [loadingDate, setLoadingDate] = useState(order?.loadingDate ?? "");
  const [unloadingDate, setUnloadingDate] = useState(order?.unloadingDate ?? "");
  const [cargo, setCargo] = useState(order?.cargo ?? lead?.cargoType ?? "");
  const [weightTons, setWeightTons] = useState(str(order?.weightTons));
  const [volumeM3, setVolumeM3] = useState(str(order?.volumeM3));
  const [vehicleType, setVehicleType] = useState(order?.vehicleType ?? "");
  const [clientRate, setClientRate] = useState(str(order?.clientRate));
  const [carrierRate, setCarrierRate] = useState(str(order?.carrierRate));
  const [carrierName, setCarrierName] = useState(order?.carrierName ?? "");
  const [driverName, setDriverName] = useState(order?.driverName ?? "");
  const [driverPhone, setDriverPhone] = useState(order?.driverPhone ?? "");
  const [vehiclePlate, setVehiclePlate] = useState(order?.vehiclePlate ?? "");
  const [comment, setComment] = useState(order?.comment ?? "");

  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pickLead = mode === "create" && !lead;
  const selectedLead = lead ?? options.find((l) => l.id === leadId);

  // При выборе лида из списка — подставляем маршрут и груз, если поля ещё пустые.
  function onPickLead(id: string) {
    setLeadId(id);
    const picked = options.find((l) => l.id === id);
    if (!picked) return;
    const route = splitRoute(picked.route);
    if (!loadingAddress.trim()) setLoadingAddress(route.from);
    if (!unloadingAddress.trim()) setUnloadingAddress(route.to);
    if (!cargo.trim() && picked.cargoType) setCargo(picked.cargoType);
  }

  const clientNum = parseNumberInput(clientRate);
  const carrierNum = parseNumberInput(carrierRate);
  const margin =
    clientNum != null && carrierNum != null && !Number.isNaN(clientNum) && !Number.isNaN(carrierNum)
      ? clientNum - carrierNum
      : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === "create" && !selectedLead) {
      setError("Выберите лида, для которого создаётся заявка");
      return;
    }

    const numbers: [string, string][] = [
      [weightTons, "Вес"],
      [volumeM3, "Объём"],
      [clientRate, "Ставка клиента"],
      [carrierRate, "Ставка перевозчика"],
    ];
    for (const [value, label] of numbers) {
      const n = parseNumberInput(value);
      if (n !== null && (Number.isNaN(n) || n < 0)) {
        setError(`«${label}» — укажите неотрицательное число`);
        return;
      }
    }

    const payload: OrderInput = {
      status,
      loadingAddress,
      unloadingAddress,
      loadingDate: loadingDate || null,
      unloadingDate: unloadingDate || null,
      cargo,
      weightTons: parseNumberInput(weightTons),
      volumeM3: parseNumberInput(volumeM3),
      vehicleType,
      clientRate: clientNum,
      carrierRate: carrierNum,
      carrierName,
      driverName,
      driverPhone,
      vehiclePlate,
      comment,
    };

    startTransition(async () => {
      const res =
        mode === "edit" && order
          ? await safe(updateOrder)(order.id, payload)
          : await safe(createOrder)(selectedLead!.id, payload);
      if (res.ok) onSaved(res.order);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>
          {mode === "edit" && order ? `Заявка №${order.number}` : "Новая заявка"}
        </DialogTitle>
        <DialogDescription>
          {mode === "edit" && order
            ? `Клиент: ${order.client.company}`
            : selectedLead
              ? `Клиент: ${selectedLead.company}`
              : "Заявка создаётся из лида — выберите его в списке"}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-5">
        {pickLead && (
          <Field label="Лид (клиент)" required>
            <NativeSelect
              value={leadId}
              onChange={(e) => onPickLead(e.target.value)}
              required
              autoFocus
            >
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

        <Section title="Маршрут и сроки">
          <Field label="Откуда (адрес загрузки)" required className="sm:col-span-2">
            <Input
              value={loadingAddress}
              onChange={(e) => setLoadingAddress(e.target.value)}
              required
              placeholder="Москва, ул. Складская, 1"
            />
          </Field>
          <Field label="Куда (адрес выгрузки)" required className="sm:col-span-2">
            <Input
              value={unloadingAddress}
              onChange={(e) => setUnloadingAddress(e.target.value)}
              required
              placeholder="Казань, ул. Промышленная, 5"
            />
          </Field>
          <Field label="Дата загрузки">
            <Input
              type="date"
              value={loadingDate}
              onChange={(e) => setLoadingDate(e.target.value)}
            />
          </Field>
          <Field label="Дата выгрузки">
            <Input
              type="date"
              value={unloadingDate}
              min={loadingDate || undefined}
              onChange={(e) => setUnloadingDate(e.target.value)}
            />
          </Field>
        </Section>

        <Section title="Груз и транспорт">
          <Field label="Груз" className="sm:col-span-2">
            <Input
              value={cargo}
              onChange={(e) => setCargo(e.target.value)}
              placeholder="Палеты, 33 места"
            />
          </Field>
          <Field label="Вес, т">
            <Input
              value={weightTons}
              onChange={(e) => setWeightTons(e.target.value)}
              inputMode="decimal"
              placeholder="20"
            />
          </Field>
          <Field label="Объём, м³">
            <Input
              value={volumeM3}
              onChange={(e) => setVolumeM3(e.target.value)}
              inputMode="decimal"
              placeholder="82"
            />
          </Field>
          <Field label="Тип ТС" className="sm:col-span-2">
            <Input
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value)}
              list="vehicle-types"
              placeholder="Тент 20 т"
            />
            <datalist id="vehicle-types">
              {VEHICLE_TYPES.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </Field>
        </Section>

        <Section title="Финансы">
          <Field label="Ставка клиента, ₽">
            <Input
              value={clientRate}
              onChange={(e) => setClientRate(e.target.value)}
              inputMode="decimal"
              placeholder="150000"
            />
          </Field>
          <Field label="Ставка перевозчика, ₽">
            <Input
              value={carrierRate}
              onChange={(e) => setCarrierRate(e.target.value)}
              inputMode="decimal"
              placeholder="120000"
            />
          </Field>
          <div className="text-sm sm:col-span-2">
            Маржа:{" "}
            <span
              className={
                margin == null
                  ? "text-muted-foreground"
                  : margin < 0
                    ? "font-semibold text-destructive"
                    : "font-semibold text-emerald-600 dark:text-emerald-400"
              }
            >
              {margin == null ? "укажите обе ставки" : `${formatMoney(margin)} ₽`}
            </span>
          </div>
        </Section>

        <Section title="Перевозчик и водитель">
          <Field label="Перевозчик" className="sm:col-span-2">
            <Input
              value={carrierName}
              onChange={(e) => setCarrierName(e.target.value)}
              placeholder="ИП Петров А. А."
            />
          </Field>
          <Field label="Водитель">
            <Input
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="ФИО"
            />
          </Field>
          <Field label="Телефон водителя">
            <Input
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
              placeholder="+7 (___) ___-__-__"
            />
          </Field>
          <Field label="Госномер">
            <Input
              value={vehiclePlate}
              onChange={(e) => setVehiclePlate(e.target.value)}
              placeholder="А123ВС 777"
            />
          </Field>
          <Field label="Статус">
            <NativeSelect
              value={status}
              onChange={(e) => setStatus(e.target.value as OrderStatus)}
            >
              {ORDER_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </Section>

        <Field label="Комментарий">
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="Особые условия: ворота до 18:00, нужен пропуск…"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </Field>

        {error && <p className="text-sm font-medium text-destructive">{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "create" ? "Создать заявку" : "Сохранить"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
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
