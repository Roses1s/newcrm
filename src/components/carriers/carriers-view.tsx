"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, Truck } from "lucide-react";
import { createCarrier, deleteCarrier, updateCarrier, type CarrierInput } from "@/actions/carriers";
import { safe } from "@/lib/safe-action";
import { formatDateShort } from "@/lib/utils";
import { useBoardSearch } from "@/components/board-search";
import { CarriersHeader } from "@/components/carriers/carriers-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CarrierRow, CompanySuggestion } from "@/lib/types";
import { CompanySuggest } from "@/components/companies/company-suggest";

function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е");
}

type DialogState = { type: "create" } | { type: "edit"; carrier: CarrierRow } | { type: "delete"; carrier: CarrierRow } | null;

/**
 * Раздел «Перевозчики» (0.17.2): таблица справочника — название, ИНН,
 * контакт, e-mail, заявок, последняя заявка. Поиск в шапке фильтрует строки
 * (название, ИНН, контакт, e-mail). Добавить, изменить, удалить — любой.
 */
export function CarriersView({ carriers }: { carriers: CarrierRow[] }) {
  const router = useRouter();
  const { query } = useBoardSearch();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
    if (!words.length) return carriers;
    return carriers.filter((c) => {
      const hay = normalize([c.name, c.inn ?? "", c.contact ?? "", c.email ?? ""].join(" "));
      return words.every((w) => hay.includes(w));
    });
  }, [carriers, query]);

  function done(text: string) {
    setDialog(null);
    setNotice(text);
    window.setTimeout(() => setNotice(null), 5000);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <CarriersHeader
        active="list"
        action={
          <Button onClick={() => setDialog({ type: "create" })}>
            <Plus className="h-4 w-4" />
            Добавить перевозчика
          </Button>
        }
      />

      {notice && (
        <div data-carrier-notice className="rounded-xl bg-money-soft px-4 py-2.5 text-sm font-medium text-money">
          {notice}
        </div>
      )}

      {carriers.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[0.875rem] border bg-card px-6 py-12 text-center text-sm text-muted-foreground shadow-sm">
          <Truck className="h-6 w-6" />
          Перевозчиков пока нет — они появятся после сохранения заявок с перевозчиком
        </div>
      ) : (
        <div data-carriers className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
          <table className="w-full min-w-[50rem] text-[0.8125rem] tabular-nums">
            <thead className="border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3">
              <tr>
                <th className="px-3.5 py-3 font-semibold">Перевозчик</th>
                <th className="px-3.5 py-3 font-semibold">ИНН</th>
                <th className="px-3.5 py-3 font-semibold">Контакт</th>
                <th className="px-3.5 py-3 font-semibold">E-mail</th>
                <th className="px-3.5 py-3 text-center font-semibold">Заявок</th>
                <th className="px-3.5 py-3 font-semibold">Последняя заявка</th>
                <th className="px-3.5 py-3 text-right font-semibold">
                  <span className="sr-only">Действия</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} data-carrier-row={c.id} className="border-b last:border-0 hover:bg-surface-hover">
                  <td data-c-name className="max-w-[18rem] px-3.5 py-2.5 font-semibold">
                    <Link href={`/carriers/${c.id}`} className="hover:text-primary hover:underline" title="Карточка: направления и рейсы">
                      {c.name}
                    </Link>
                  </td>
                  <td data-c-inn className="px-3.5 py-2.5 font-mono text-xs">
                    {c.inn ?? <span className="text-muted-foreground">—</span>}
                  </td>
                  <td data-c-contact className="max-w-[16rem] px-3.5 py-2.5">
                    {c.contact ?? <span className="text-muted-foreground">—</span>}
                  </td>
                  <td data-c-email className="px-3.5 py-2.5">
                    {c.email ? (
                      <a href={`mailto:${c.email}`} className="hover:text-primary hover:underline">
                        {c.email}
                      </a>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td data-c-count className="px-3.5 py-2.5 text-center">
                    {c.orderCount}
                  </td>
                  <td data-c-last className="px-3.5 py-2.5">
                    {c.lastOrderAt ? formatDateShort(c.lastOrderAt) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3.5 py-1.5">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Изменить"
                        aria-label="Изменить перевозчика"
                        onClick={() => setDialog({ type: "edit", carrier: c })}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Удалить"
                        aria-label="Удалить перевозчика"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setDialog({ type: "delete", carrier: c })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3.5 py-8 text-center text-muted-foreground">
                    Ничего не найдено
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        «Заявок» и «Последняя заявка» — по всем заявкам CRM (по ИНН, без ИНН — по названию). Клик по названию —
        карточка перевозчика с направлениями и рейсами. Правка и удаление перевозчика здесь не меняют уже созданные
        заявки — в них хранится своя копия данных.
      </p>

      <Dialog open={dialog?.type === "create" || dialog?.type === "edit"} onOpenChange={(o) => !o && setDialog(null)}>
        {(dialog?.type === "create" || dialog?.type === "edit") && (
          <CarrierForm
            key={dialog.type === "edit" ? dialog.carrier.id : "new"}
            carrier={dialog.type === "edit" ? dialog.carrier : undefined}
            onClose={() => setDialog(null)}
            onSaved={(name, created) => done(created ? `Перевозчик «${name}» добавлен` : `Перевозчик «${name}» сохранён`)}
          />
        )}
      </Dialog>

      <Dialog open={dialog?.type === "delete"} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog?.type === "delete" && (
          <DeleteCarrier
            key={dialog.carrier.id}
            carrier={dialog.carrier}
            onClose={() => setDialog(null)}
            onDone={() => done(`Перевозчик «${dialog.carrier.name}» удалён из справочника`)}
          />
        )}
      </Dialog>
    </div>
  );
}

export function CarrierForm({
  carrier,
  onClose,
  onSaved,
}: {
  carrier?: CarrierRow;
  onClose: () => void;
  onSaved: (name: string, created: boolean) => void;
}) {
  const [f, setF] = useState<CarrierInput>({
    name: carrier?.name ?? "",
    inn: carrier?.inn ?? "",
    contact: carrier?.contact ?? "",
    email: carrier?.email ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (k: keyof CarrierInput) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  // Подсказка DaData (0.18.3): название и ИНН; контакт и e-mail — свои.
  const pickCompany = (c: CompanySuggestion) => setF({ ...f, name: c.name, inn: c.inn });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = carrier ? await safe(updateCarrier)(carrier.id, f) : await safe(createCarrier)(f);
      if (res.ok) onSaved(f.name.replace(/\s+/g, " ").trim(), !carrier);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{carrier ? "Изменить перевозчика" : "Новый перевозчик"}</DialogTitle>
        <DialogDescription>Уже созданные заявки не изменятся — в них своя копия данных</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" data-carrier-form>
        <div className="space-y-1.5">
          <Label htmlFor="carrier-name">Название</Label>
          <CompanySuggest query={f.name} onPick={pickCompany}>
            <Input id="carrier-name" value={f.name} onChange={set("name")} required maxLength={300} placeholder="ООО «Перевозчик» или ИНН" autoComplete="off" />
          </CompanySuggest>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="carrier-inn">ИНН</Label>
          <CompanySuggest query={f.inn} onPick={pickCompany}>
            <Input id="carrier-inn" value={f.inn} onChange={set("inn")} inputMode="numeric" maxLength={14} placeholder="10 или 12 цифр" autoComplete="off" />
          </CompanySuggest>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="carrier-contact">Контакт</Label>
          <Input id="carrier-contact" value={f.contact} onChange={set("contact")} maxLength={300} placeholder="Имя, телефон" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="carrier-email">E-mail</Label>
          <Input
            id="carrier-email"
            type="email"
            inputMode="email"
            value={f.email}
            onChange={set("email")}
            maxLength={254}
            placeholder="mail@company.ru"
          />
        </div>
        {error && <p className="text-sm font-medium text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
            {carrier ? "Сохранить" : "Добавить"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function DeleteCarrier({ carrier, onClose, onDone }: { carrier: CarrierRow; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function confirm() {
    setError(null);
    startTransition(async () => {
      const res = await safe(deleteCarrier)(carrier.id);
      if (res.ok) onDone();
      else setError(res.error);
    });
  }
  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Удалить перевозчика?</DialogTitle>
        <DialogDescription>
          «{carrier.name}» исчезнет из справочника и подсказок. Заявки с ним не изменятся. Если сохранить заявку с этим
          перевозчиком снова, он вернётся в справочник.
        </DialogDescription>
      </DialogHeader>
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="button" variant="destructive" disabled={pending} onClick={confirm}>
          Удалить
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
