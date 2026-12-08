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
import { NativeSelect } from "@/components/ui/native-select";
import { createLead } from "@/actions/leads";
import type { CompanySuggestion, LeadDTO } from "@/lib/types";
import { CompanySuggest } from "@/components/companies/company-suggest";
import { safe } from "@/lib/safe-action";
import { OverlapNotice, useLeadOverlaps } from "@/components/leads/lead-overlap";
import { LEAD_LIMITS } from "@/lib/constants";

interface ManagerOption {
  id: string;
  name: string;
}

/**
 * Создание лида (0.12.3): только Компания, ИНН, Контактное лицо, Телефон,
 * E-mail (с 0.14.4)
 * (у администратора ещё «Ответственный»). Лид попадает в первый этап
 * ответственного, приоритет 0, без даты звонка. Остальное — на странице лида.
 */
export function LeadFormDialog({
  open,
  isAdmin,
  managers,
  defaultManagerId,
  onSaved,
  onCancel,
}: {
  open: boolean;
  isAdmin: boolean;
  managers: ManagerOption[];
  /** Админ на доске менеджера — он выбран по умолчанию. */
  defaultManagerId?: string | null;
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
          isAdmin={isAdmin}
          managers={managers}
          defaultManagerId={defaultManagerId ?? null}
          onSaved={onSaved}
          onCancel={onCancel}
        />
      )}
    </Dialog>
  );
}

function LeadFormInner({
  isAdmin,
  managers,
  defaultManagerId,
  onSaved,
  onCancel,
}: {
  isAdmin: boolean;
  managers: ManagerOption[];
  defaultManagerId: string | null;
  onSaved: (lead: LeadDTO) => void;
  onCancel: () => void;
}) {
  const [company, setCompany] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [inn, setInn] = useState("");
  const pickCompany = (c: CompanySuggestion) => {
    setCompany(c.name);
    setInn(c.inn);
  };
  const [email, setEmail] = useState("");
  const [managerId, setManagerId] = useState(
    defaultManagerId && managers.some((m) => m.id === defaultManagerId)
      ? defaultManagerId
      : managers[0]?.id ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Пересечения (0.19.0): лид с тем же ИНН — создать нельзя; телефон, e-mail — предупреждение.
  const overlaps = useLeadOverlaps({ inn, phone, email });
  const innTaken = overlaps.some((o) => o.field === "inn");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await safe(createLead)({
        company,
        inn: inn || null,
        email: email || null,
        contactName,
        phone,
        // Этап — первый у ответственного («Новый»), приоритет 0, без даты.
        assignedManagerId: isAdmin ? managerId : undefined,
      });
      if (res.ok && res.lead) onSaved(res.lead);
      else setError(res.error ?? "Не удалось создать лида");
    });
  }

  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>Создать лида</DialogTitle>
        <DialogDescription>Заполните данные нового лида</DialogDescription>
      </DialogHeader>

      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        {/* Подсказки DaData (0.18.3): по названию или полному ИНН — выбор подставляет оба поля. */}
        <Field label="Компания" required className="col-span-2">
          <CompanySuggest query={company} onPick={pickCompany}>
            <Input
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              required
              maxLength={LEAD_LIMITS.company}
              placeholder="ООО «ТрансЛогистик» или ИНН"
              autoComplete="off"
            />
          </CompanySuggest>
        </Field>

        <Field label="ИНН" className="col-span-2">
          <CompanySuggest query={inn} onPick={pickCompany}>
            <Input
              value={inn}
              onChange={(e) => setInn(e.target.value)}
              inputMode="numeric"
              maxLength={20}
              placeholder="10 или 12 цифр"
              aria-label="ИНН"
              autoComplete="off"
            />
          </CompanySuggest>
          <OverlapNotice overlaps={overlaps} field="inn" blockText="Второй лид с этим ИНН создать нельзя." />
        </Field>

        <Field label="Контактное лицо">
          <Input
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            maxLength={LEAD_LIMITS.contactName}
            placeholder="Имя, фамилия"
          />
        </Field>

        <Field label="Телефон" required>
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            maxLength={LEAD_LIMITS.phone}
            placeholder="+7 (___) ___-__-__"
          />
        </Field>
        <OverlapNotice overlaps={overlaps} field="phone" className="col-span-2" />

        <Field label="E-mail" className="col-span-2">
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={LEAD_LIMITS.email}
            placeholder="logist@company.ru"
            aria-label="E-mail"
            autoComplete="off"
          />
          <OverlapNotice overlaps={overlaps} field="email" />
        </Field>

        {isAdmin ? (
          <Field label="Ответственный" required className="col-span-2">
            <NativeSelect
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              required
              aria-label="Ответственный"
            >
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </NativeSelect>
            {managers.length === 0 && (
              <p className="text-xs text-destructive">
                Нет активных менеджеров. Добавьте менеджера в разделе «Пользователи».
              </p>
            )}
          </Field>
        ) : null}

        {!isAdmin && (
          <p className="col-span-2 text-xs text-muted-foreground">
            Лид появится у вас в первом этапе. Остальные данные — на странице лида.
          </p>
        )}

        {error && <p className="col-span-2 text-sm font-medium text-destructive">{error}</p>}

        <DialogFooter className="col-span-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending || innTaken}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Создать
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
