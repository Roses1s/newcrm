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
import { createOrder } from "@/actions/orders";
import type { LeadOption, OrderDTO, OrderInput } from "@/lib/types";
import { safe } from "@/lib/safe-action";

/**
 * Форма новой заявки (0.14): номер, маршрут, даты и перевозчик. Остальное
 * (груз, цены и налог, водитель, комментарий) — на странице заявки.
 * - lead: создание из конкретного лида;
 * - leadOptions: создание из раздела «Заявки» с выбором лида.
 */
export function OrderFormDialog(props: {
  open: boolean;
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
  lead,
  leadOptions,
  onSaved,
  onCancel,
}: {
  lead?: LeadOption;
  leadOptions?: LeadOption[];
  onSaved: (order: OrderDTO) => void;
  onCancel: () => void;
}) {
  const options = useMemo(() => leadOptions ?? [], [leadOptions]);
  const [leadId, setLeadId] = useState(lead?.id ?? "");

  const [number, setNumber] = useState("");
  const [loadingAddress, setLoadingAddress] = useState("");
  const [unloadingAddress, setUnloadingAddress] = useState("");
  const [loadingDate, setLoadingDate] = useState("");
  const [unloadingDate, setUnloadingDate] = useState("");
  const [carrierName, setCarrierName] = useState("");
  const [carrierInn, setCarrierInn] = useState("");
  const [carrierContact, setCarrierContact] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pickLead = !lead;
  const selectedLead = lead ?? options.find((l) => l.id === leadId);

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
    const inn = carrierInn.replace(/\s/g, "");
    if (inn && !/^(\d{10}|\d{12})$/.test(inn)) {
      setError("ИНН перевозчика — 10 или 12 цифр");
      return;
    }

    const payload: OrderInput = {
      number: num ? Number(num) : null,
      status: "NEW",
      loadingAddress,
      unloadingAddress,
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
      driverName: null,
      driverPhone: null,
      vehiclePlate: null,
      comment: null,
    };

    startTransition(async () => {
      const res = await safe(createOrder)(selectedLead.id, payload);
      if (res.ok) onSaved(res.order);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Новая заявка</DialogTitle>
        <DialogDescription>
          {selectedLead
            ? `Клиент: ${selectedLead.company}. Груз, цены и водителя можно указать на странице заявки.`
            : "Заявка создаётся из лида — выберите его в списке"}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="space-y-5" data-order-form>
        {pickLead && (
          <Field label="Лид (клиент)" required>
            <NativeSelect value={leadId} onChange={(e) => setLeadId(e.target.value)} required autoFocus>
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

        <Field label="Номер заявки">
          <Input
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            inputMode="numeric"
            maxLength={10}
            placeholder="Пусто — следующий по порядку"
            className="sm:w-64"
            autoFocus={!pickLead}
          />
        </Field>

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
            <Input type="date" value={loadingDate} onChange={(e) => setLoadingDate(e.target.value)} />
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

        <Section title="Перевозчик">
          <Field label="Перевозчик" className="sm:col-span-2">
            <Input
              value={carrierName}
              onChange={(e) => setCarrierName(e.target.value)}
              placeholder="ООО «Перевозчик»"
            />
          </Field>
          <Field label="ИНН перевозчика">
            <Input
              value={carrierInn}
              onChange={(e) => setCarrierInn(e.target.value)}
              inputMode="numeric"
              maxLength={14}
              placeholder="10 или 12 цифр"
            />
          </Field>
          <Field label="Контакт перевозчика">
            <Input
              value={carrierContact}
              onChange={(e) => setCarrierContact(e.target.value)}
              maxLength={300}
              placeholder="Имя, телефон"
            />
          </Field>
        </Section>

        {error && <p className="text-sm font-medium text-destructive">{error}</p>}

        <DialogFooter>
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
