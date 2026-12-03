"use client";

import { useState, useTransition } from "react";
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
import { STAGES } from "@/lib/constants";
import { createLead, updateLead } from "@/actions/leads";
import type {
  CreateLeadInput,
  LeadDTO,
  LeadStage,
  UpdateLeadInput,
} from "@/lib/types";

interface ManagerOption {
  id: string;
  name: string;
}

export function LeadFormDialog({
  open,
  mode,
  lead,
  isAdmin,
  managers,
  onSaved,
  onCancel,
}: {
  open: boolean;
  mode: "create" | "edit";
  lead?: LeadDTO;
  isAdmin: boolean;
  managers: ManagerOption[];
  onSaved: (lead: LeadDTO) => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
    >
      {open && (
        <LeadFormInner
          key={`${mode}-${lead?.id ?? "new"}`}
          mode={mode}
          lead={lead}
          isAdmin={isAdmin}
          managers={managers}
          onSaved={onSaved}
          onCancel={onCancel}
        />
      )}
    </Dialog>
  );
}

function LeadFormInner({
  mode,
  lead,
  isAdmin,
  managers,
  onSaved,
  onCancel,
}: {
  mode: "create" | "edit";
  lead?: LeadDTO;
  isAdmin: boolean;
  managers: ManagerOption[];
  onSaved: (lead: LeadDTO) => void;
  onCancel: () => void;
}) {
  const [company, setCompany] = useState(lead?.company ?? "");
  const [contactName, setContactName] = useState(lead?.contactName ?? "");
  const [phone, setPhone] = useState(lead?.phone ?? "");
  const [dealAmount, setDealAmount] = useState(
    lead?.dealAmount != null ? String(lead.dealAmount) : "",
  );
  const [stage, setStage] = useState<LeadStage>(lead?.stage ?? "NEW");
  const [route, setRoute] = useState(lead?.route ?? "");
  const [cargoType, setCargoType] = useState(lead?.cargoType ?? "");
  const [budget, setBudget] = useState(lead?.budget ?? "");
  const [nextCallDate, setNextCallDate] = useState(lead?.nextCallDate ?? "");
  const [managerId, setManagerId] = useState(
    lead?.assignedManager.id ?? managers[0]?.id ?? "",
  );
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const deal = dealAmount.trim() === "" ? null : Number(dealAmount);
    if (dealAmount.trim() !== "" && Number.isNaN(deal)) {
      setError("Сумма сделки должна быть числом");
      return;
    }

    const payload = {
      company,
      contactName,
      phone,
      dealAmount: deal,
      stage,
      route,
      cargoType,
      budget,
      nextCallDate: nextCallDate || null,
      assignedManagerId: isAdmin ? managerId : undefined,
      comment: mode === "create" ? comment : undefined,
    };

    startTransition(async () => {
      if (mode === "create") {
        const res = await createLead(payload as CreateLeadInput);
        if (res.ok && res.lead) onSaved(res.lead);
        else setError(res.error ?? "Не удалось создать лида");
      } else if (lead) {
        const res = await updateLead({
          id: lead.id,
          ...(payload as Omit<CreateLeadInput, "comment">),
        } as UpdateLeadInput);
        if (res.ok && res.lead) onSaved(res.lead);
        else setError(res.error ?? "Не удалось сохранить изменения");
      }
    });
  }

  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>
          {mode === "create" ? "Создать лида" : "Редактировать лида"}
        </DialogTitle>
        <DialogDescription>
          {mode === "create"
            ? "Заполните данные нового лида"
            : "Внесите изменения и сохраните"}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Название компании / ФИО" required className="col-span-2">
          <Input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            required
            placeholder="ООО «ТрансЛогистик»"
          />
        </Field>

        <Field label="Контактное лицо">
          <Input
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            placeholder="Имя, фамилия"
          />
        </Field>

        <Field label="Телефон" required>
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            placeholder="+7 (___) ___-__-__"
          />
        </Field>

        <Field label="Сумма сделки, ₽">
          <Input
            value={dealAmount}
            onChange={(e) => setDealAmount(e.target.value)}
            inputMode="numeric"
            placeholder="250000"
          />
        </Field>

        <Field label="Этап">
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value as LeadStage)}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Маршрут">
          <Input
            value={route}
            onChange={(e) => setRoute(e.target.value)}
            placeholder="Москва → Казань"
          />
        </Field>

        <Field label="Тип груза">
          <Input
            value={cargoType}
            onChange={(e) => setCargoType(e.target.value)}
            placeholder="Палетированный"
          />
        </Field>

        <Field label="Бюджет">
          <Input
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            placeholder="до 300 000 ₽"
          />
        </Field>

        <Field label="Дата следующего звонка">
          <Input
            type="date"
            value={nextCallDate}
            onChange={(e) => setNextCallDate(e.target.value)}
            aria-label="Дата следующего звонка"
          />
        </Field>

        {isAdmin ? (
          <Field label="Ответственный менеджер" required className="col-span-2">
            <select
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              required
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {lead && !managers.some((m) => m.id === lead.assignedManager.id) && (
                <option value={lead.assignedManager.id}>
                  {`${lead.assignedManager.name} (отключён)`}
                </option>
              )}
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            {managers.length === 0 && (
              <p className="text-xs text-destructive">
                Нет активных менеджеров. Добавьте менеджера в разделе «Пользователи».
              </p>
            )}
          </Field>
        ) : (
          <p className="col-span-2 text-xs text-muted-foreground">
            Ответственный менеджер — вы. Назначить другого может администратор.
          </p>
        )}

        {mode === "create" && (
          <Field label="Комментарий (необязательно)" className="col-span-2">
            <Input
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Первый комментарий в Chatter"
            />
          </Field>
        )}

        {error && (
          <p className="col-span-2 text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        <DialogFooter className="col-span-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "create" ? "Создать" : "Сохранить"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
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
