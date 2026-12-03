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
import { PriorityStars } from "@/components/priority-stars";
import { createLead } from "@/actions/leads";
import type { LeadDTO, StageDTO } from "@/lib/types";
import { safe } from "@/lib/safe-action";
import { LEAD_LIMITS } from "@/lib/constants";

interface ManagerOption {
  id: string;
  name: string;
}

/**
 * Создание лида. Редактирование — на странице лида (по одному полю).
 */
export function LeadFormDialog({
  open,
  isAdmin,
  managers,
  defaultManagerId,
  stagesByManager,
  onSaved,
  onCancel,
}: {
  open: boolean;
  isAdmin: boolean;
  managers: ManagerOption[];
  /** Админ на доске менеджера — он выбран по умолчанию. */
  defaultManagerId?: string | null;
  /** Этапы менеджеров (у менеджера — только его). */
  stagesByManager: Record<string, StageDTO[]>;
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
          stagesByManager={stagesByManager}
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
  stagesByManager,
  onSaved,
  onCancel,
}: {
  isAdmin: boolean;
  managers: ManagerOption[];
  defaultManagerId: string | null;
  stagesByManager: Record<string, StageDTO[]>;
  onSaved: (lead: LeadDTO) => void;
  onCancel: () => void;
}) {
  const [company, setCompany] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [priority, setPriority] = useState(0);
  const [nextCallDate, setNextCallDate] = useState("");
  const [managerId, setManagerId] = useState(
    defaultManagerId && managers.some((m) => m.id === defaultManagerId)
      ? defaultManagerId
      : managers[0]?.id ?? "",
  );
  // У менеджера — его собственные этапы (единственный ключ).
  const stageOwner = isAdmin ? managerId : Object.keys(stagesByManager)[0] ?? "";
  const stages = stagesByManager[stageOwner] ?? [];
  const [stageId, setStageId] = useState("");
  const effectiveStageId = stages.some((s) => s.id === stageId) ? stageId : stages[0]?.id ?? "";
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await safe(createLead)({
        company,
        contactName,
        phone,
        stageId: effectiveStageId || null,
        priority,
        nextCallDate: nextCallDate || null,
        assignedManagerId: isAdmin ? managerId : undefined,
        comment,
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
        <Field label="Компания" required className="col-span-2">
          <Input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            required
            maxLength={LEAD_LIMITS.company}
            placeholder="ООО «ТрансЛогистик»"
          />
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

        <Field label="Этап">
          <NativeSelect
            value={effectiveStageId}
            onChange={(e) => setStageId(e.target.value)}
            aria-label="Этап"
          >
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </Field>

        <Field label="Дата следующего звонка">
          <Input
            type="date"
            value={nextCallDate}
            onChange={(e) => setNextCallDate(e.target.value)}
            aria-label="Дата следующего звонка"
          />
        </Field>

        <Field label="Приоритет" className="col-span-2">
          <PriorityStars value={priority} onChange={setPriority} size="md" />
        </Field>

        {!isAdmin && (
          <p className="col-span-2 text-xs text-muted-foreground">
            Ответственный — вы. Назначить другого может администратор.
          </p>
        )}

        <Field label="Комментарий (необязательно)" className="col-span-2">
          <Input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Первое примечание в чаттере"
          />
        </Field>

        {error && <p className="col-span-2 text-sm font-medium text-destructive">{error}</p>}

        <DialogFooter className="col-span-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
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
