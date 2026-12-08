"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, PhoneCall } from "lucide-react";
import { Card } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { LeadPriorityControl } from "@/components/leads/lead-header-actions";
import { TagsField } from "@/components/leads/tags-field";
import { updateLead } from "@/actions/leads";
import { APP_TIME_ZONE, cn } from "@/lib/utils";
import type { BoardLeadDTO, CompanySuggestion, LeadDTO, ManagerOption, TagDTO, UpdateLeadInput } from "@/lib/types";
import { CompanySuggest } from "@/components/companies/company-suggest";
import { safe } from "@/lib/safe-action";
import { OverlapNotice, useLeadOverlaps } from "@/components/leads/lead-overlap";
import { trackSave } from "@/lib/save-state";
import { EDO_OPERATORS, LEAD_LIMITS } from "@/lib/constants";

type Field =
  | "company"
  | "inn"
  | "contactName"
  | "phone"
  | "email"
  | "assignedManagerId"
  | "edoOperator"
  | "accountant"
  | "nextCallDate";

function valuesOf(lead: LeadDTO): Record<Field, string> {
  return {
    company: lead.company,
    inn: lead.inn ?? "",
    contactName: lead.contactName ?? "",
    phone: lead.phone,
    email: lead.email ?? "",
    assignedManagerId: lead.assignedManager?.id ?? "",
    edoOperator: lead.edoOperator ?? "",
    accountant: lead.accountant ?? "",
    nextCallDate: lead.nextCallDate ?? "",
  };
}

/** Классы поля: в покое выглядит как текст, при наведении — рамка и фон, при фокусе — акцент. */
const INPUT =
  "h-[2.125rem] w-full min-w-0 rounded-lg border border-transparent bg-transparent px-2 text-[0.8125rem] font-semibold text-foreground transition-[background-color,border-color,box-shadow] placeholder:font-normal placeholder:text-ink-4 hover:border-border hover:bg-surface-2 focus:border-primary focus:bg-card focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none disabled:cursor-default disabled:hover:border-transparent disabled:hover:bg-transparent";

/**
 * Карточка «Клиент · Реквизиты и контакты» (как в макете): строки
 * «подпись слева — поле справа». Поля редактируются сразу: Enter или уход
 * с поля — сохранить, Esc — вернуть прежнее значение.
 */
export function LeadInfoCard({
  lead,
  isAdmin,
  managers,
  allTags,
  accountants,
}: {
  lead: BoardLeadDTO;
  isAdmin: boolean;
  /** Активные менеджеры — для передачи лида (админ или ответственный). */
  managers: ManagerOption[];
  /** Набор тегов ответственного менеджера. */
  allTags: TagDTO[];
  /** Подсказки для поля «Бухгалтер» (уже введённые у лидов менеджера). */
  accountants: string[];
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(() => valuesOf(lead));
  const [error, setError] = useState<{ field: Field; text: string } | null>(null);
  // Пересечения (0.19.0): ИНН, телефон и e-mail — как вводятся сейчас.
  const [typed, setTyped] = useState<{ inn?: string; phone?: string; email?: string }>({});
  const overlaps = useLeadOverlaps(
    { inn: typed.inn ?? saved.inn, phone: typed.phone ?? saved.phone, email: typed.email ?? saved.email },
    lead.id,
  );
  // Менеджер передаёт свой лид: сначала подтверждение (после передачи доступа к лиду не будет).
  const [transfer, setTransfer] = useState<{ id: string; name: string } | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [pending, startTransition] = useTransition();

  // Данные страницы обновились (router.refresh) — подтягиваем.
  useEffect(() => setSaved(valuesOf(lead)), [lead]);

  function save(field: Field, raw: string, confirmed = false): void {
    if (field === "assignedManagerId" && !isAdmin && !confirmed && raw !== saved.assignedManagerId) {
      setTransfer({ id: raw, name: managers.find((m) => m.id === raw)?.name ?? "другому менеджеру" });
      return;
    }
    const value = field === "nextCallDate" || field === "assignedManagerId" || field === "edoOperator" ? raw : raw.trim();
    if (value === saved[field]) {
      if (error?.field === field) setError(null);
      return;
    }
    if ((field === "company" || field === "phone") && !value) {
      setError({ field, text: field === "company" ? "Укажите название компании" : "Укажите телефон" });
      return;
    }
    const input: UpdateLeadInput = { id: lead.id };
    if (field === "company") input.company = value;
    if (field === "contactName") input.contactName = value || null;
    if (field === "phone") input.phone = value;
    if (field === "nextCallDate") input.nextCallDate = value || null;
    if (field === "assignedManagerId") input.assignedManagerId = value;
    if (field === "inn") input.inn = value || null;
    if (field === "email") input.email = value || null;
    if (field === "edoOperator") input.edoOperator = value || null;
    if (field === "accountant") input.accountant = value || null;
    persist(field, input);
  }

  /** Компания из подсказки DaData (0.18.3): название и ИНН одним сохранением. */
  function pickCompany(field: "company" | "inn", c: CompanySuggestion) {
    if (c.name === saved.company && c.inn === saved.inn) return;
    persist(field, { id: lead.id, company: c.name, inn: c.inn });
  }

  function persist(field: Field, input: UpdateLeadInput) {
    setError(null);
    startTransition(async () => {
      const res = await trackSave(() => safe(updateLead)(input));
      if (!res.ok || !res.lead) {
        setError({ field, text: res.error ?? "Не удалось сохранить" });
        return;
      }
      setSaved(valuesOf(res.lead));
      if (field === "assignedManagerId" && !isAdmin) {
        // Лид теперь у другого менеджера — возвращаемся на свою доску.
        const params = new URLSearchParams({ transferred: res.lead.company, to: res.lead.assignedManager?.name ?? "" });
        router.push(`/leads?${params}`);
        return;
      }
      // Обновляем шапку, теги (при смене продавца) и историю в чаттере.
      router.refresh();
    });
  }

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });
  const callState = !saved.nextCallDate
    ? null
    : saved.nextCallDate < today
      ? "overdue"
      : saved.nextCallDate === today
        ? "today"
        : null;

  const common = { onSave: save, error };
  const managerName = lead.assignedManager.name;

  return (
    <Card className="overflow-visible" data-lead-card>
      <div className="flex items-start gap-2 px-5 pb-1.5 pt-4">
        <div>
          <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">Клиент</h2>
          <p className="mt-0.5 text-[0.71875rem] text-ink-3">Реквизиты и контакты</p>
        </div>
        {pending && <Loader2 className="mt-1 h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>
      <div className="flex flex-col px-5 pb-3" data-lead-info>
        <TextRow
          {...common}
          field="company"
          label="Компания"
          value={saved.company}
          placeholder="ООО «Ромашка»"
          maxLength={LEAD_LIMITS.company}
          onCompany={(c) => pickCompany("company", c)}
        />
        <TextRow
          {...common}
          field="inn"
          label="ИНН"
          value={saved.inn}
          mono
          inputMode="numeric"
          placeholder="10 или 12 цифр"
          maxLength={LEAD_LIMITS.inn}
          filter={(v) => v.replace(/\D/g, "")}
          onCompany={(c) => pickCompany("inn", c)}
          onDraft={(v) => setTyped((t) => (t.inn === v ? t : { ...t, inn: v }))}
        />
        <OverlapNotice
          overlaps={overlaps}
          field="inn"
          className="my-1"
          blockText={(typed.inn ?? saved.inn) !== saved.inn ? "Сохранить этот ИНН нельзя — он уже у другого лида." : null}
        />
        <TextRow {...common} field="contactName" label="Контакт" value={saved.contactName} placeholder="Фамилия Имя" maxLength={LEAD_LIMITS.contactName} />
        <TextRow
          {...common}
          field="phone"
          label="Телефон"
          value={saved.phone}
          type="tel"
          mono
          inputMode="tel"
          placeholder="+7 900 000-00-00"
          maxLength={LEAD_LIMITS.phone}
          onDraft={(v) => setTyped((t) => (t.phone === v ? t : { ...t, phone: v }))}
          extra={
            saved.phone ? (
              <a
                href={`tel:${saved.phone.replace(/[^\d+]/g, "")}`}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-money-soft hover:text-money"
                title="Позвонить"
                aria-label="Позвонить"
              >
                <PhoneCall className="h-3.5 w-3.5" />
              </a>
            ) : null
          }
        />
        <OverlapNotice overlaps={overlaps} field="phone" className="my-1" />
        <TextRow
          {...common}
          field="email"
          label="E-mail"
          value={saved.email}
          type="email"
          placeholder="name@example.ru"
          maxLength={LEAD_LIMITS.email}
          onDraft={(v) => setTyped((t) => (t.email === v ? t : { ...t, email: v }))}
        />
        <OverlapNotice overlaps={overlaps} field="email" className="my-1" />
        <Row label="Приоритет">
          <div className="px-2 py-1">
            <LeadPriorityControl leadId={lead.id} priority={lead.priority} />
          </div>
        </Row>
        <Row label="Теги" top>
          <TagsField leadId={lead.id} value={lead.tags} allTags={allTags} canEdit />
        </Row>
        <SelectRow
          {...common}
          field="assignedManagerId"
          label="Продавец"
          value={saved.assignedManagerId}
          resetKey={resetKey}
          icon={<UserAvatar name={managerName} size="sm" className="shrink-0" />}
          options={[
            ...(managers.some((m) => m.id === saved.assignedManagerId)
              ? []
              : [{ value: saved.assignedManagerId, label: `${managerName} (отключён)` }]),
            ...managers.map((m) => ({ value: m.id, label: m.name })),
          ]}
        />
        {transfer && (
          <div
            className="my-1 flex flex-wrap items-center gap-2 rounded-lg bg-warn-soft px-3 py-2 text-xs font-medium text-warn"
            role="alertdialog"
            data-transfer-confirm
          >
            <span className="min-w-0 flex-1">
              Передать лид менеджеру {transfer.name}? После передачи лид исчезнет с вашей доски.
            </span>
            <button
              type="button"
              onClick={() => {
                setTransfer(null);
                setResetKey((k) => k + 1);
              }}
              className="h-7 rounded-md border bg-card px-2.5 font-semibold text-foreground"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const to = transfer.id;
                setTransfer(null);
                save("assignedManagerId", to, true);
              }}
              className="h-7 rounded-md bg-primary px-2.5 font-semibold text-primary-foreground"
            >
              Передать
            </button>
          </div>
        )}
        <SelectRow
          {...common}
          field="edoOperator"
          label="Оператор ЭДО"
          value={saved.edoOperator}
          options={[{ value: "", label: "Не указан" }, ...EDO_OPERATORS]}
        />
        <TextRow
          {...common}
          field="accountant"
          label="Бухгалтер"
          value={saved.accountant}
          placeholder="Не назначен"
          maxLength={LEAD_LIMITS.accountant}
          suggestions={accountants}
        />
        <TextRow
          {...common}
          field="nextCallDate"
          label="Дата следующего звонка"
          value={saved.nextCallDate}
          type="date"
          className={cn(callState === "overdue" && "text-destructive", callState === "today" && "text-warn")}
          extra={
            callState ? (
              <span className={cn("shrink-0 pr-1 text-[0.71875rem] font-medium", callState === "overdue" ? "text-destructive" : "text-warn")}>
                {callState === "today" ? "сегодня" : "просрочен"}
              </span>
            ) : null
          }
        />
      </div>
      {error && (
        <p className="px-5 pb-4 text-sm font-medium text-destructive" role="alert">
          {error.text}
        </p>
      )}
    </Card>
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
        "flex min-h-[2.5rem] gap-3 border-b py-[0.1875rem] last:border-b-0",
        top ? "items-start" : "items-center",
      )}
      data-field={field}
      data-row={label}
    >
      <span className={cn("w-[9.5rem] shrink-0 text-[0.75rem] text-ink-3", top && "pt-1.5")}>{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
    </div>
  );
}

type Common = {
  onSave: (field: Field, value: string) => void;
  error: { field: Field; text: string } | null;
};

function TextRow({
  field,
  label,
  value,
  onSave,
  error,
  type = "text",
  mono,
  inputMode,
  placeholder,
  maxLength,
  filter,
  extra,
  suggestions,
  className,
  onCompany,
  onDraft,
}: Common & {
  field: Field;
  label: string;
  value: string;
  type?: "text" | "tel" | "email" | "date";
  mono?: boolean;
  inputMode?: "numeric" | "tel" | "email" | "text";
  placeholder?: string;
  maxLength?: number;
  filter?: (v: string) => string;
  extra?: React.ReactNode;
  suggestions?: string[];
  className?: string;
  /** Подсказки компаний DaData (0.18.3, «Компания» и «ИНН»): выбор — название и ИНН. */
  onCompany?: (c: CompanySuggestion) => void;
  /** Текущий ввод (0.19.0, пересечения ИНН/телефона/e-mail). */
  onDraft?: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const onDraftRef = useRef(onDraft);
  onDraftRef.current = onDraft;
  useEffect(() => {
    onDraftRef.current?.(draft);
  }, [draft]);
  const focused = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Esc — отмена: blur после неё не должен сохранять.
  const skipBlur = useRef(false);
  const listId = suggestions?.length ? `lead-${field}-list` : undefined;

  // Новое значение с сервера — если пользователь сейчас не правит поле.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);

  const invalid = error?.field === field;

  const input = (
      <input
        ref={inputRef}
        type={type}
        value={draft}
        aria-label={label}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        maxLength={maxLength}
        inputMode={inputMode}
        list={listId}
        autoComplete="off"
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(e) => setDraft(filter ? filter(e.target.value) : e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            skipBlur.current = true;
            setDraft(value);
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          focused.current = false;
          if (skipBlur.current) {
            skipBlur.current = false;
            return;
          }
          onSave(field, draft);
        }}
        className={cn(
          INPUT,
          mono && "font-mono text-xs tracking-[0.01em]",
          type === "date" && "max-w-[11rem] [color-scheme:light] dark:[color-scheme:dark]",
          invalid && "border-destructive/60 bg-destructive-soft hover:border-destructive/60",
          className,
        )}
      />
  );

  return (
    <Row label={label} field={field}>
      {onCompany ? (
        <CompanySuggest
          query={draft}
          className="w-full min-w-0"
          onPick={(c) => {
            // Поле показывает выбранное; уход с поля после выбора ничего не сохраняет — сохранит onCompany.
            skipBlur.current = true;
            setDraft(field === "inn" ? c.inn : c.name);
            inputRef.current?.blur();
            onCompany(c);
          }}
        >
          {input}
        </CompanySuggest>
      ) : (
        input
      )}
      {listId && (
        <datalist id={listId}>
          {suggestions!.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {extra}
    </Row>
  );
}

function SelectRow({
  field,
  label,
  value,
  options,
  onSave,
  error,
  icon,
  resetKey,
}: Common & {
  field: Field;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  icon?: React.ReactNode;
  /** Изменение — вернуть сохранённое значение (отмена подтверждения). */
  resetKey?: number;
}) {
  const invalid = error?.field === field;
  // Выбранное значение сразу; при ошибке (новый объект error) — назад к сохранённому.
  const [current, setCurrent] = useState(value);
  useEffect(() => setCurrent(value), [value, error, resetKey]);
  return (
    <Row label={label} field={field}>
      <div className="relative flex min-w-0 flex-1 items-center">
        {icon && <span className="pointer-events-none absolute left-2 flex items-center">{icon}</span>}
        <select
          value={current}
          aria-label={label}
          onChange={(e) => {
            setCurrent(e.target.value);
            onSave(field, e.target.value);
          }}
          className={cn(
            INPUT,
            "cursor-pointer appearance-none truncate pr-8",
            icon && "pl-9",
            !current && "font-normal text-ink-4",
            invalid && "border-destructive/60 bg-destructive-soft",
          )}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-ink-3" />
      </div>
    </Row>
  );
}
