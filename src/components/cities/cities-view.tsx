"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, GitMerge, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  createCity,
  deleteCity,
  deleteCityAlias,
  mergeCity,
  mergeCitySpelling,
  updateCity,
  type CityInput,
} from "@/actions/cities";
import { safe } from "@/lib/safe-action";
import { cityRowMatches } from "@/lib/city-screen";
import { searchWords } from "@/lib/carrier-trips";
import { cn, formatDateShort } from "@/lib/utils";
import { useBoardSearch } from "@/components/board-search";
import { CitySuggest } from "@/components/cities/city-suggest";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CityOption, CityOrderRef, CityRow, CitySpellingRow, DadataSuggestion } from "@/lib/types";

export type CitiesTab = "manual" | "used" | "all";

const THEAD = "border-b bg-surface-2 text-left text-[0.65625rem] uppercase tracking-[0.07em] text-ink-3";
const TH = "px-3.5 py-3 font-semibold";

/** «в 1 заявке», «в 5 заявках». */
export function inOrders(n: number): string {
  return `${n} ${n % 10 === 1 && n % 100 !== 11 ? "заявке" : "заявках"}`;
}

type DialogState =
  | { type: "merge-spelling"; row: CitySpellingRow }
  | { type: "merge-city"; city: CityRow }
  | { type: "create"; from?: CitySpellingRow }
  | { type: "edit"; city: CityRow }
  | { type: "delete"; city: CityRow }
  | null;

/**
 * Экран «Города» (0.18.1), для всех: вкладки «В заявках» (по умолчанию с
 * 0.19.3), «Не из справочника» (написания из заявок без города справочника)
 * и «Весь справочник».
 * Поиск в шапке фильтрует строки. Клик по строке — номера заявок.
 */
export function CitiesView({
  tab,
  spellings,
  cities,
  regions,
}: {
  tab: CitiesTab;
  spellings: CitySpellingRow[];
  cities: CityRow[];
  regions: string[];
}) {
  const router = useRouter();
  const { query } = useBoardSearch();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [aliasError, setAliasError] = useState<string | null>(null);

  const used = useMemo(() => cities.filter((c) => c.orderCount > 0), [cities]);
  const words = searchWords(query);
  const shownSpellings = spellings.filter((r) => cityRowMatches([r.name, ...r.variants], words));
  const shownCities = (tab === "used" ? used : cities).filter((c) =>
    cityRowMatches([c.name, c.region, ...c.aliases.map((a) => a.name)], words),
  );

  function done(text: string) {
    setDialog(null);
    setNotice(text);
    window.setTimeout(() => setNotice(null), 6000);
    router.refresh();
  }

  async function removeAlias(id: string, name: string, city: string) {
    setAliasError(null);
    const res = await safe(deleteCityAlias)(id);
    if (res.ok) done(`Написание «${name}» больше не связывается с «${city}». Заявки не изменились`);
    else setAliasError(res.error);
  }

  const tabs: { value: CitiesTab; label: string; count: number }[] = [
    { value: "used", label: "В заявках", count: used.length },
    { value: "manual", label: "Не из справочника", count: spellings.length },
    { value: "all", label: "Весь справочник", count: cities.length },
  ];

  return (
    <div className="flex flex-col gap-4" data-cities={tab}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Города</h1>
          <p className="text-sm text-muted-foreground">Один город — одно написание во всех заявках</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav
            aria-label="Вкладки раздела «Города»"
            data-cities-tabs
            className="inline-flex h-[2.125rem] items-center gap-0.5 rounded-full border bg-card p-0.5 shadow-xs"
          >
            {tabs.map((t) => (
              <Link
                key={t.value}
                href={t.value === "used" ? "/cities" : `/cities?view=${t.value}`}
                aria-current={t.value === tab ? "page" : undefined}
                data-cities-tab={t.value}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-full px-3 text-[0.78125rem] font-semibold transition-colors",
                  t.value === tab ? "bg-primary-soft text-primary-ink" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
                <span data-tab-count className="tabular-nums opacity-70">
                  {t.count}
                </span>
              </Link>
            ))}
          </nav>
          <Button onClick={() => setDialog({ type: "create" })}>
            <Plus className="h-4 w-4" />
            Добавить место
          </Button>
        </div>
      </div>

      {notice && (
        <div data-city-notice className="rounded-xl bg-money-soft px-4 py-2.5 text-sm font-medium text-money">
          {notice}
        </div>
      )}
      {aliasError && <p className="text-sm font-medium text-destructive">{aliasError}</p>}

      {tab === "manual" ? (
        spellings.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-[0.875rem] border bg-card px-6 py-12 text-center text-sm text-muted-foreground shadow-sm">
            <MapPin className="h-6 w-6" />
            Все города в заявках — из справочника
          </div>
        ) : (
          <SpellingsTable
            rows={shownSpellings}
            onMerge={(row) => setDialog({ type: "merge-spelling", row })}
            onAdd={(row) => setDialog({ type: "create", from: row })}
          />
        )
      ) : (
        <CitiesTable
          rows={shownCities}
          onEdit={(city) => setDialog({ type: "edit", city })}
          onMerge={(city) => setDialog({ type: "merge-city", city })}
          onDelete={(city) => setDialog({ type: "delete", city })}
          onRemoveAlias={removeAlias}
        />
      )}

      <p className="text-xs text-muted-foreground">
        {tab === "manual"
          ? "Написания из заявок, которых нет в справочнике («г. Питер» и «питер» — одна строка). «Объединить» заменяет текст города во всех этих заявках и запоминает написание: новые заявки с ним свяжутся сами. «В справочник» — сделать написание своим местом."
          : "Начальный список — 1117 городов России (HFLabs «Города России», CC BY-SA 4.0); его города не меняются и не удаляются. Свои места можно изменить (текст поменяется во всех заявках), объединить с другим городом и удалить, если их нет в заявках. «×» у написания — забыть его (заявки не меняются)."}
      </p>

      <Dialog open={dialog?.type === "merge-spelling" || dialog?.type === "merge-city"} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog?.type === "merge-spelling" && (
          <MergeDialog
            key={dialog.row.key}
            subject={dialog.row.name}
            count={dialog.row.orderCount}
            onClose={() => setDialog(null)}
            onMerge={(target) => safe(mergeCitySpelling)(dialog.row.key, target.id)}
            onDone={(target, n) => done(`«${dialog.row.name}» → «${target.name}»: изменено в ${inOrders(n)}`)}
          />
        )}
        {dialog?.type === "merge-city" && (
          <MergeDialog
            key={dialog.city.id}
            subject={dialog.city.name}
            excludeId={dialog.city.id}
            count={dialog.city.orderCount}
            removes
            onClose={() => setDialog(null)}
            onMerge={(target) => safe(mergeCity)(dialog.city.id, target.id)}
            onDone={(target, n) => done(`«${dialog.city.name}» объединено с «${target.name}»: изменено в ${inOrders(n)}`)}
          />
        )}
      </Dialog>

      <Dialog open={dialog?.type === "create" || dialog?.type === "edit"} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog?.type === "create" && (
          <CityForm
            key={dialog.from?.key ?? "new"}
            from={dialog.from}
            regions={regions}
            onClose={() => setDialog(null)}
            onSaved={(name, n) =>
              done(n ? `Место «${name}» добавлено и связано с ${n} ${n % 10 === 1 && n % 100 !== 11 ? "заявкой" : "заявками"}` : `Место «${name}» добавлено`)
            }
          />
        )}
        {dialog?.type === "edit" && (
          <CityForm
            key={dialog.city.id}
            city={dialog.city}
            regions={regions}
            onClose={() => setDialog(null)}
            onSaved={(name, n) => done(n ? `Место «${name}» сохранено, изменено в ${inOrders(n)}` : `Место «${name}» сохранено`)}
          />
        )}
      </Dialog>

      <Dialog open={dialog?.type === "delete"} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog?.type === "delete" && (
          <DeleteCity key={dialog.city.id} city={dialog.city} onClose={() => setDialog(null)} onDone={() => done(`Место «${dialog.city.name}» удалено`)} />
        )}
      </Dialog>
    </div>
  );
}

/** Номера заявок: свои (и у Admin — все) — ссылки, чужие — номер без ссылки. */
function OrderNumbers({ orders }: { orders: CityOrderRef[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.8125rem] tabular-nums" data-city-orders>
      {orders.map((o) =>
        o.canOpen ? (
          <Link key={o.number} href={`/orders/${o.number}`} className="font-semibold text-primary hover:underline">
            №{o.number}
          </Link>
        ) : (
          <span key={o.number} className="text-muted-foreground" title="Заявка другого менеджера">
            №{o.number}
          </span>
        ),
      )}
    </div>
  );
}

function useOpenRows() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return { open, toggle };
}

/** Строка, раскрывающаяся кликом (и Enter / пробелом), — кроме кликов по кнопкам. */
function rowProps(key: string, toggle: (k: string) => void, isOpen: boolean, enabled = true) {
  if (!enabled) return {};
  return {
    onClick: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest("button, a")) return;
      toggle(key);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle(key);
      }
    },
    tabIndex: 0,
    "aria-expanded": isOpen,
  };
}

function Chevron({ open, hidden }: { open: boolean; hidden?: boolean }) {
  if (hidden) return <span className="inline-block w-3.5 shrink-0" />;
  return open ? (
    <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
  ) : (
    <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
  );
}

function SpellingsTable({
  rows,
  onMerge,
  onAdd,
}: {
  rows: CitySpellingRow[];
  onMerge: (row: CitySpellingRow) => void;
  onAdd: (row: CitySpellingRow) => void;
}) {
  const { open, toggle } = useOpenRows();
  return (
    <div data-city-spellings className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
      <table className="w-full min-w-[44rem] text-[0.8125rem] tabular-nums">
        <thead className={THEAD}>
          <tr>
            <th className={TH}>Написание</th>
            <th className={cn(TH, "text-center")}>Заявок</th>
            <th className={TH}>Последняя заявка</th>
            <th className={cn(TH, "text-right")}>
              <span className="sr-only">Действия</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isOpen = open.has(r.key);
            return (
              <Fragment key={r.key}>
                <tr
                  data-spelling={r.key}
                  {...rowProps(r.key, toggle, isOpen)}
                  className="cursor-pointer border-b last:border-0 hover:bg-surface-hover focus:bg-surface-hover focus:outline-none"
                >
                  <td className="px-3.5 py-2.5">
                    <span className="inline-flex items-start gap-1.5">
                      <Chevron open={isOpen} />
                      <span>
                        <span className="font-semibold" data-s-name>
                          {r.name}
                        </span>
                        {r.variants.length > 1 && (
                          <span className="block text-xs text-muted-foreground" data-s-variants>
                            также: {r.variants.slice(1).join(", ")}
                          </span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td data-s-count className="px-3.5 py-2.5 text-center">
                    {r.orderCount}
                  </td>
                  <td className="px-3.5 py-2.5">{r.lastOrderAt ? formatDateShort(r.lastOrderAt) : "—"}</td>
                  <td className="px-3.5 py-1.5">
                    <div className="flex justify-end gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => onMerge(r)} data-s-merge title="Заменить на город из справочника">
                        <GitMerge className="h-3.5 w-3.5" />
                        Объединить
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onAdd(r)} data-s-add title="Сделать своим местом в справочнике">
                        <Plus className="h-3.5 w-3.5" />В справочник
                      </Button>
                    </div>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-b bg-surface-2/40 last:border-0">
                    <td colSpan={4} className="px-3.5 py-2.5 pl-9">
                      <OrderNumbers orders={r.orders} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="px-3.5 py-8 text-center text-muted-foreground">
                Ничего не найдено
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function CitiesTable({
  rows,
  onEdit,
  onMerge,
  onDelete,
  onRemoveAlias,
}: {
  rows: CityRow[];
  onEdit: (c: CityRow) => void;
  onMerge: (c: CityRow) => void;
  onDelete: (c: CityRow) => void;
  onRemoveAlias: (id: string, name: string, city: string) => void;
}) {
  const { open, toggle } = useOpenRows();
  return (
    <div data-city-list className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
      <table className="w-full min-w-[50rem] text-[0.8125rem] tabular-nums">
        <thead className={THEAD}>
          <tr>
            <th className={TH}>Город</th>
            <th className={TH}>Другие написания</th>
            <th className={cn(TH, "text-center")}>Заявок</th>
            <th className={TH}>Последняя заявка</th>
            <th className={cn(TH, "text-right")}>
              <span className="sr-only">Действия</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const isOpen = open.has(c.id);
            const own = c.source === "MANUAL";
            const canOpen = c.orderCount > 0;
            return (
              <Fragment key={c.id}>
                <tr
                  data-city-row={c.id}
                  {...rowProps(c.id, toggle, isOpen, canOpen)}
                  className={cn("border-b last:border-0 hover:bg-surface-hover focus:bg-surface-hover focus:outline-none", canOpen && "cursor-pointer")}
                >
                  <td className="px-3.5 py-2.5">
                    <span className="inline-flex items-start gap-1.5">
                      <Chevron open={isOpen} hidden={!canOpen} />
                      <span>
                        <span className="font-semibold" data-c-name>
                          {c.name}
                        </span>
                        {own && (
                          <span data-c-own className="ml-1.5 rounded-full bg-primary-soft px-1.5 py-0.5 text-[0.6875rem] font-semibold text-primary-ink">
                            своё место
                          </span>
                        )}
                        {c.source === "DADATA" && (
                          <span data-c-dadata className="ml-1.5 text-[0.6875rem] font-medium text-muted-foreground" title="Добавлен из подсказок DaData">
                            DaData
                          </span>
                        )}
                        {c.region && (
                          <span className="block text-xs text-muted-foreground" data-c-region>
                            {c.region}
                          </span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex flex-wrap gap-1" data-c-aliases>
                      {c.aliases.map((a) => (
                        <span key={a.id} data-alias={a.id} className="inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-xs">
                          {a.name}
                          <button
                            type="button"
                            className="grid h-4 w-4 place-items-center rounded-full text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                            onClick={() => onRemoveAlias(a.id, a.name, c.name)}
                            aria-label={`Забыть написание «${a.name}»`}
                            title="Забыть написание (заявки не меняются)"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td data-c-count className="px-3.5 py-2.5 text-center">
                    {c.orderCount}
                  </td>
                  <td className="px-3.5 py-2.5">{c.lastOrderAt ? formatDateShort(c.lastOrderAt) : "—"}</td>
                  <td className="px-3.5 py-1.5">
                    {own && (
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" title="Изменить" aria-label="Изменить место" onClick={() => onEdit(c)} data-c-edit>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Объединить с другим городом"
                          aria-label="Объединить место с другим городом"
                          onClick={() => onMerge(c)}
                          data-c-merge
                        >
                          <GitMerge className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={c.orderCount ? "Место есть в заявках — сначала объедините его" : "Удалить"}
                          aria-label="Удалить место"
                          className="text-destructive hover:text-destructive"
                          disabled={c.orderCount > 0}
                          onClick={() => onDelete(c)}
                          data-c-delete
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-b bg-surface-2/40 last:border-0">
                    <td colSpan={5} className="px-3.5 py-2.5 pl-9">
                      <OrderNumbers orders={c.orders} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={5} className="px-3.5 py-8 text-center text-muted-foreground">
                Ничего не найдено
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** «Объединить с…»: выбор города справочника и подтверждение (отменить нельзя). */
function MergeDialog({
  subject,
  count,
  excludeId,
  removes,
  onClose,
  onMerge,
  onDone,
}: {
  subject: string;
  count: number;
  excludeId?: string;
  /** Объединяется своё место — оно будет удалено. */
  removes?: boolean;
  onClose: () => void;
  onMerge: (target: CityOption) => Promise<{ ok: true; count: number } | { ok: false; error: string }>;
  onDone: (target: CityOption, count: number) => void;
}) {
  const [text, setText] = useState("");
  const [target, setTarget] = useState<CityOption | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    if (!target) return;
    setError(null);
    startTransition(async () => {
      const res = await onMerge(target);
      if (res.ok) onDone(target, res.count);
      else setError(res.error);
    });
  }

  return (
    <DialogContent className="max-w-md" data-merge-dialog>
      <DialogHeader>
        <DialogTitle>Объединить «{subject}»</DialogTitle>
        <DialogDescription>Выберите город из справочника</DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="merge-target">Город</Label>
        <CitySuggest
          query={text}
          onPick={(c) => {
            if (c.id === excludeId) return;
            setTarget(c);
            setText(c.name);
          }}
        >
          <Input
            id="merge-target"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setTarget(null);
            }}
            autoComplete="off"
            placeholder="Начните вводить название"
            maxLength={100}
          />
        </CitySuggest>
        {target?.region && <p className="text-xs text-muted-foreground">{target.region}</p>}
      </div>
      {target && (
        <p className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive" data-merge-warning>
          {count > 0 ? (
            <>
              В {inOrders(count)} текст «{subject}» заменится на «{target.name}».{" "}
            </>
          ) : null}
          {removes ? `Место «${subject}» будет удалено, его написания перейдут к «${target.name}». ` : null}
          Отменить нельзя.
        </p>
      )}
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="button" disabled={!target || pending} onClick={confirm}>
          Объединить
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** Своё место: добавить (с нуля или из написания) и изменить. */
function CityForm({
  city,
  from,
  regions,
  onClose,
  onSaved,
}: {
  city?: CityRow;
  from?: CitySpellingRow;
  regions: string[];
  onClose: () => void;
  onSaved: (name: string, count: number) => void;
}) {
  const [f, setF] = useState<CityInput>({ name: city?.name ?? from?.name ?? "", region: city?.region ?? "" });
  // Выбрано из подсказки DaData (0.18.2) — место сохранится как город DaData.
  const [fias, setFias] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (k: keyof CityInput) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value });
    setFias(null);
  };
  const pickDadata = (d: DadataSuggestion) => {
    setF({ name: d.name, region: d.region ?? "" });
    setFias(d.fiasId);
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = city ? await safe(updateCity)(city.id, f) : await safe(createCity)(f, from?.key, fias ?? undefined);
      if (res.ok) onSaved(f.name.replace(/\s+/g, " ").trim(), res.count);
      else setError(res.error);
    });
  }

  const renamed = !!city && city.orderCount > 0 && f.name.trim() !== city.name;
  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{city ? "Изменить место" : "Новое место"}</DialogTitle>
        <DialogDescription>
          {from
            ? `Заявки с написанием «${from.name}» (${from.orderCount}) будут связаны с новым местом`
            : city
              ? "Новое название заменится во всех заявках с этим местом"
              : "Город, посёлок, промзона — появится в подсказках у всех"}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" data-city-form>
        <div className="space-y-1.5">
          <Label htmlFor="city-name">Название</Label>
          {city ? (
            <Input id="city-name" value={f.name} onChange={set("name")} required maxLength={100} placeholder="Шушары" />
          ) : (
            <CitySuggest mode="dadata" query={f.name} onPick={() => {}} onPickDadata={pickDadata}>
              <Input id="city-name" value={f.name} onChange={set("name")} required maxLength={100} placeholder="Шушары" autoComplete="off" />
            </CitySuggest>
          )}
          {fias && (
            <p className="text-xs text-muted-foreground" data-city-from-dadata>
              Из подсказок DaData — название и регион, как в ФИАС
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="city-region">Регион</Label>
          <Input id="city-region" value={f.region} onChange={set("region")} maxLength={100} list="city-regions" placeholder="Ленинградская обл" />
          <datalist id="city-regions">
            {regions.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </div>
        {renamed && (
          <p className="text-sm text-muted-foreground" data-rename-warning>
            Текст изменится в {inOrders(city.orderCount)}.
          </p>
        )}
        {error && <p className="text-sm font-medium text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={pending}>
            {city ? "Сохранить" : "Добавить"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function DeleteCity({ city, onClose, onDone }: { city: CityRow; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function confirm() {
    setError(null);
    startTransition(async () => {
      const res = await safe(deleteCity)(city.id);
      if (res.ok) onDone();
      else setError(res.error);
    });
  }
  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Удалить место?</DialogTitle>
        <DialogDescription>«{city.name}» исчезнет из справочника и подсказок. В заявках его нет.</DialogDescription>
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
