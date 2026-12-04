"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, Loader2, Phone, PhoneCall, User, UserCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { updateLead } from "@/actions/leads";
import { APP_TIME_ZONE, cn, formatDay } from "@/lib/utils";
import type { LeadDTO, ManagerOption, UpdateLeadInput } from "@/lib/types";
import { safe } from "@/lib/safe-action";
import { LEAD_LIMITS } from "@/lib/constants";

type Editable = "company" | "contactName" | "phone" | "nextCallDate" | "assignedManagerId";

/**
 * «Информация о клиенте» с редактированием по месту:
 * клик по значению — поле ввода, Enter или уход с поля — сохранить, Esc — отмена.
 */
export function LeadInfoCard({
  lead,
  isAdmin,
  managers,
}: {
  lead: LeadDTO;
  isAdmin: boolean;
  /** Активные менеджеры — для смены ответственного (только Admin). */
  managers: ManagerOption[];
}) {
  const router = useRouter();
  const [values, setValues] = useState({
    company: lead.company,
    contactName: lead.contactName ?? "",
    phone: lead.phone,
    nextCallDate: lead.nextCallDate ?? "",
    assignedManagerId: lead.assignedManager.id,
    managerName: lead.assignedManager.name,
  });
  const [editing, setEditing] = useState<Editable | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Данные страницы обновились (router.refresh) — подтягиваем.
  useEffect(() => {
    setValues({
      company: lead.company,
      contactName: lead.contactName ?? "",
      phone: lead.phone,
      nextCallDate: lead.nextCallDate ?? "",
      assignedManagerId: lead.assignedManager.id,
      managerName: lead.assignedManager.name,
    });
  }, [lead]);

  function save(field: Editable, raw: string) {
    const value = field === "nextCallDate" || field === "assignedManagerId" ? raw : raw.trim();
    if (value === values[field]) {
      setEditing(null);
      return;
    }
    if ((field === "company" || field === "phone") && !value) {
      setError(field === "company" ? "Укажите название компании" : "Укажите телефон");
      return;
    }
    const input: UpdateLeadInput = { id: lead.id };
    if (field === "company") input.company = value;
    if (field === "contactName") input.contactName = value || null;
    if (field === "phone") input.phone = value;
    if (field === "nextCallDate") input.nextCallDate = value || null;
    if (field === "assignedManagerId") input.assignedManagerId = value;

    setError(null);
    startTransition(async () => {
      const res = await safe(updateLead)(input);
      if (!res.ok || !res.lead) {
        setError(res.error ?? "Не удалось сохранить");
        return;
      }
      const l = res.lead;
      setValues({
        company: l.company,
        contactName: l.contactName ?? "",
        phone: l.phone,
        nextCallDate: l.nextCallDate ?? "",
        assignedManagerId: l.assignedManager.id,
        managerName: l.assignedManager.name,
      });
      setEditing(null);
      // Обновляем шапку и историю в чаттере.
      router.refresh();
    });
  }

  function cancel() {
    setEditing(null);
    setError(null);
  }

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });
  const callState = !values.nextCallDate
    ? null
    : values.nextCallDate < today
      ? "overdue"
      : values.nextCallDate === today
        ? "today"
        : "planned";

  const common = { editing, pending, onEdit: setEditing, onSave: save, onCancel: cancel };

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">Информация о клиенте</h2>
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        <span className="ml-auto hidden text-[0.71875rem] text-ink-3 sm:inline">Нажмите на значение, чтобы изменить</span>
      </div>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2" data-lead-info>
        <InlineField {...common} field="company" icon={Building2} label="Компания" value={values.company} />
        <InlineField
          {...common}
          field="contactName"
          icon={UserCircle}
          label="Контактное лицо"
          value={values.contactName}
        />
        <InlineField
          {...common}
          field="phone"
          icon={Phone}
          label="Телефон"
          value={values.phone}
          type="tel"
          extra={
            values.phone ? (
              <a
                href={`tel:${values.phone.replace(/[^\d+]/g, "")}`}
                className="rounded-md p-0.5 text-ink-3 hover:text-primary"
                title="Позвонить"
                aria-label="Позвонить"
                onClick={(e) => e.stopPropagation()}
              >
                <PhoneCall className="h-3.5 w-3.5" />
              </a>
            ) : null
          }
        />
        {isAdmin ? (
          <InlineField
            {...common}
            field="assignedManagerId"
            icon={User}
            label="Ответственный"
            value={values.assignedManagerId}
            display={values.managerName}
            options={[
              ...(managers.some((m) => m.id === values.assignedManagerId)
                ? []
                : [{ value: values.assignedManagerId, label: `${values.managerName} (отключён)` }]),
              ...managers.map((m) => ({ value: m.id, label: m.name })),
            ]}
          />
        ) : (
          <StaticField icon={User} label="Ответственный" value={values.managerName} />
        )}
        <InlineField
          {...common}
          field="nextCallDate"
          icon={PhoneCall}
          label="Дата следующего звонка"
          value={values.nextCallDate}
          type="date"
          display={
            values.nextCallDate ? (
              <span
                className={cn(
                  callState === "overdue" && "text-destructive",
                  callState === "today" && "text-warn",
                )}
              >
                {formatDay(values.nextCallDate)}
                {callState === "today" && " — сегодня"}
                {callState === "overdue" && " — просрочен"}
              </span>
            ) : null
          }
        />
      </div>
      {error && <p className="mt-3 text-sm font-medium text-destructive">{error}</p>}
    </Card>
  );
}

function StaticField({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[0.625rem] bg-secondary text-ink-3">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <div className="text-[0.65625rem] font-semibold uppercase tracking-[0.07em] text-ink-3">{label}</div>
        <div className="break-words py-0.5 text-[0.84375rem] font-medium">{value || "—"}</div>
      </div>
    </div>
  );
}

function InlineField({
  field,
  icon: Icon,
  label,
  value,
  display,
  type = "text",
  options,
  extra,
  editing,
  pending,
  onEdit,
  onSave,
  onCancel,
}: {
  field: Editable;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  display?: React.ReactNode;
  type?: "text" | "tel" | "date";
  options?: { value: string; label: string }[];
  extra?: React.ReactNode;
  editing: Editable | null;
  pending: boolean;
  onEdit: (f: Editable) => void;
  onSave: (f: Editable, value: string) => void;
  onCancel: () => void;
}) {
  const isEditing = editing === field;
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement & HTMLSelectElement>(null);
  // Esc/Enter уже обработаны — blur не должен сохранять повторно.
  const skipBlur = useRef(false);

  useEffect(() => {
    if (isEditing) {
      setDraft(value);
      skipBlur.current = false;
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        if (type !== "date" && !options) inputRef.current?.select?.();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      skipBlur.current = true;
      onSave(field, draft);
    } else if (e.key === "Escape") {
      e.preventDefault();
      skipBlur.current = true;
      onCancel();
    }
  }

  function onBlur() {
    if (skipBlur.current) {
      skipBlur.current = false;
      return;
    }
    onSave(field, draft);
  }

  const inputCls =
    "h-8 w-full rounded-lg border border-primary bg-card px-2 text-[0.84375rem] font-medium shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none";

  return (
    <div className="flex min-w-0 items-start gap-2.5" data-field={field}>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[0.625rem] bg-secondary text-ink-3">
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[0.65625rem] font-semibold uppercase tracking-[0.07em] text-ink-3">{label}</div>
        {isEditing ? (
          options ? (
            <select
              ref={inputRef}
              value={draft}
              disabled={pending}
              aria-label={label}
              onChange={(e) => {
                setDraft(e.target.value);
                skipBlur.current = true;
                onSave(field, e.target.value);
              }}
              onKeyDown={onKeyDown}
              onBlur={onBlur}
              className={inputCls}
            >
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              ref={inputRef}
              type={type}
              value={draft}
              disabled={pending}
              aria-label={label}
              maxLength={field in LEAD_LIMITS ? LEAD_LIMITS[field as keyof typeof LEAD_LIMITS] : 200}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              onBlur={onBlur}
              className={inputCls}
            />
          )
        ) : (
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onEdit(field)}
              disabled={pending}
              className="-mx-1 min-w-0 cursor-text break-words rounded-md px-1 py-0.5 text-left text-[0.84375rem] font-medium hover:bg-surface-hover"
              title="Нажмите, чтобы изменить"
            >
              {(display ?? value) || <span className="text-ink-4">—</span>}
            </button>
            {extra}
          </div>
        )}
      </div>
    </div>
  );
}
