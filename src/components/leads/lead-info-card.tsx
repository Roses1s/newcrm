"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PhoneCall } from "lucide-react";
import { Card } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { LeadPriorityControl } from "@/components/leads/lead-header-actions";
import { TagsField } from "@/components/leads/tags-field";
import { updateLead } from "@/actions/leads";
import { APP_TIME_ZONE, cn, formatDay } from "@/lib/utils";
import type { LeadDTO, ManagerOption, TagDTO, UpdateLeadInput } from "@/lib/types";
import { safe } from "@/lib/safe-action";
import { trackSave } from "@/lib/save-state";
import { LEAD_LIMITS } from "@/lib/constants";

type Editable = "company" | "contactName" | "phone" | "nextCallDate" | "assignedManagerId";

/**
 * Карточка «Клиент · Реквизиты и контакты» (как в макете): строки
 * «подпись слева — значение справа» с редактированием по месту:
 * клик по значению — поле ввода, Enter или уход с поля — сохранить, Esc — отмена.
 */
export function LeadInfoCard({
  lead,
  isAdmin,
  managers,
  allTags,
}: {
  lead: LeadDTO;
  isAdmin: boolean;
  /** Активные менеджеры — для смены ответственного (только Admin). */
  managers: ManagerOption[];
  /** Набор тегов ответственного менеджера. */
  allTags: TagDTO[];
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
      const res = await trackSave(() => safe(updateLead)(input));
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
    <Card className="overflow-visible">
      <div className="flex items-start gap-2 px-5 pb-2 pt-4">
        <div>
          <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">Клиент</h2>
          <p className="mt-0.5 text-[0.71875rem] text-ink-3">Реквизиты и контакты</p>
        </div>
        {pending && <Loader2 className="mt-1 h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        <span className="ml-auto mt-1 hidden text-[0.71875rem] text-ink-4 sm:inline">Нажмите на значение, чтобы изменить</span>
      </div>
      <div className="flex flex-col px-5 pb-3" data-lead-info>
        <InlineField {...common} field="company" label="Компания" value={values.company} />
        <InlineField {...common} field="contactName" label="Контакт" value={values.contactName} />
        <InlineField
          {...common}
          field="phone"
          label="Телефон"
          value={values.phone}
          type="tel"
          mono
          extra={
            values.phone ? (
              <a
                href={`tel:${values.phone.replace(/[^\d+]/g, "")}`}
                className="rounded-md p-1 text-ink-3 hover:text-money"
                title="Позвонить"
                aria-label="Позвонить"
                onClick={(e) => e.stopPropagation()}
              >
                <PhoneCall className="h-3.5 w-3.5" />
              </a>
            ) : null
          }
        />
        <Row label="Приоритет">
          <div className="px-2 py-0.5">
            <LeadPriorityControl leadId={lead.id} priority={lead.priority} />
          </div>
        </Row>
        <Row label="Теги" top>
          <TagsField leadId={lead.id} value={lead.tags} allTags={allTags} canEdit />
        </Row>
        {isAdmin ? (
          <InlineField
            {...common}
            field="assignedManagerId"
            label="Ответственный"
            value={values.assignedManagerId}
            display={<ManagerValue name={values.managerName} />}
            options={[
              ...(managers.some((m) => m.id === values.assignedManagerId)
                ? []
                : [{ value: values.assignedManagerId, label: `${values.managerName} (отключён)` }]),
              ...managers.map((m) => ({ value: m.id, label: m.name })),
            ]}
          />
        ) : (
          <Row label="Ответственный">
            <div className="px-2 py-1 text-[0.8125rem] font-medium">
              <ManagerValue name={values.managerName} />
            </div>
          </Row>
        )}
        <InlineField
          {...common}
          field="nextCallDate"
          label="Дата звонка"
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
      {error && <p className="px-5 pb-4 text-sm font-medium text-destructive">{error}</p>}
    </Card>
  );
}

function ManagerValue({ name }: { name: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <UserAvatar name={name} size="sm" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Строка карточки: подпись слева, значение справа. */
function Row({
  label,
  top,
  children,
  field,
}: {
  label: string;
  top?: boolean;
  children: React.ReactNode;
  field?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[2.375rem] gap-2.5 border-b py-[0.1875rem] last:border-b-0",
        top ? "items-start" : "items-center",
      )}
      data-field={field}
      data-row={label}
    >
      <span className={cn("w-[7.5rem] shrink-0 text-[0.75rem] text-ink-3", top && "pt-1.5")}>{label}</span>
      <div className="flex min-w-0 flex-1 items-center">{children}</div>
    </div>
  );
}

function InlineField({
  field,
  label,
  mono,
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
  label: string;
  mono?: boolean;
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

  const inputCls = cn(
    "h-8 w-full rounded-lg border border-primary bg-card px-2 text-[0.8125rem] font-medium shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none",
    mono && "font-mono text-xs",
  );

  return (
    <Row label={label} field={field}>
      <div className="min-w-0 flex-1">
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
              className={cn(
                "flex min-h-8 min-w-0 flex-1 cursor-text items-center break-words rounded-lg border border-transparent px-2 py-1 text-left text-[0.8125rem] font-medium transition-colors hover:border-border hover:bg-surface-2",
                mono && "font-mono text-xs tracking-[0.01em]",
              )}
              title="Нажмите, чтобы изменить"
            >
              {(display ?? value) || <span className="text-ink-4">—</span>}
            </button>
            {extra}
          </div>
        )}
      </div>
    </Row>
  );
}
