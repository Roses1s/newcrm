"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Pencil, Trash2 } from "lucide-react";
import { buildDirections, searchWords, tripMatches } from "@/lib/carrier-trips";
import { formatDateShort } from "@/lib/utils";
import { useBoardSearch } from "@/components/board-search";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CarrierForm, DeleteCarrier } from "@/components/carriers/carriers-view";
import { CARRIERS_LIST_HREF } from "@/components/carriers/carriers-header";
import { DirectionsTable, TripsTable } from "@/components/carriers/directions-view";
import type { CarrierRow, CarrierTrip } from "@/lib/types";

function Req({ label, value, attr }: { label: string; value: React.ReactNode; attr: string }) {
  return (
    <div className="min-w-0" data-req={attr}>
      <div className="text-[0.6875rem] uppercase tracking-[0.07em] text-ink-3">{label}</div>
      <div className="truncate text-[0.8125rem] font-semibold">{value || <span className="font-normal text-muted-foreground">—</span>}</div>
    </div>
  );
}

/**
 * Карточка перевозчика (0.17.3): реквизиты (изменить / удалить — любой),
 * «Направления» (откуда → куда, рейсов, последняя ставка, мин–макс) и
 * «Рейсы» — заявки с этим перевозчиком и его ставкой. Поиск в шапке
 * отбирает рейсы (город, кузов, №).
 */
export function CarrierCard({ carrier, trips }: { carrier: CarrierRow; trips: CarrierTrip[] }) {
  const router = useRouter();
  const { query } = useBoardSearch();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const shown = useMemo(() => {
    const words = searchWords(query);
    return trips.filter((t) => tripMatches(t, words));
  }, [trips, query]);
  const rows = useMemo(() => buildDirections(shown), [shown]);

  return (
    <div className="flex flex-col gap-4" data-carrier-card={carrier.id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={CARRIERS_LIST_HREF} className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
            Перевозчики
          </Link>
          <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">{carrier.name}</h1>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setDialog("edit")}>
            <Pencil className="h-4 w-4" />
            Изменить
          </Button>
          <Button variant="destructive" onClick={() => setDialog("delete")}>
            <Trash2 className="h-4 w-4" />
            Удалить
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 rounded-[0.875rem] border bg-card px-5 py-4 shadow-sm md:grid-cols-5">
        <Req label="ИНН" attr="inn" value={carrier.inn && <span className="font-mono text-xs">{carrier.inn}</span>} />
        <Req label="Контакт" attr="contact" value={carrier.contact} />
        <Req
          label="E-mail"
          attr="email"
          value={
            carrier.email && (
              <a href={`mailto:${carrier.email}`} className="hover:text-primary hover:underline">
                {carrier.email}
              </a>
            )
          }
        />
        <Req label="Заявок" attr="count" value={String(carrier.orderCount)} />
        <Req label="Последняя заявка" attr="last" value={carrier.lastOrderAt && formatDateShort(carrier.lastOrderAt)} />
      </div>

      <section className="flex flex-col gap-2" data-carrier-directions>
        <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">Направления</h2>
        {trips.length === 0 ? (
          <p className="rounded-[0.875rem] border bg-card px-5 py-6 text-center text-sm text-muted-foreground shadow-sm">
            Рейсов пока нет — здесь появятся заявки, где указаны этот перевозчик и его ставка
          </p>
        ) : (
          <DirectionsTable rows={rows} showCarriers={false} />
        )}
      </section>

      {trips.length > 0 && (
        <section className="flex flex-col gap-2" data-carrier-trips>
          <h2 className="text-[0.9375rem] font-bold tracking-[-0.01em]">
            Рейсы <span className="font-normal text-muted-foreground">· {shown.length}</span>
          </h2>
          <div className="overflow-x-auto rounded-[0.875rem] border bg-card shadow-sm">
            <TripsTable trips={shown} showCarrier={false} />
          </div>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        Рейсы — заявки с этим перевозчиком (по ИНН, без ИНН — по названию), где указана его ставка; «Заявок» — все
        заявки с ним. Ставка — как в заявке (с налогом), ниже — без НДС. Номер чужой заявки — без ссылки.
      </p>

      <Dialog open={dialog === "edit"} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === "edit" && (
          <CarrierForm
            carrier={carrier}
            onClose={() => setDialog(null)}
            onSaved={() => {
              setDialog(null);
              router.refresh();
            }}
          />
        )}
      </Dialog>
      <Dialog open={dialog === "delete"} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === "delete" && (
          <DeleteCarrier carrier={carrier} onClose={() => setDialog(null)} onDone={() => router.push(CARRIERS_LIST_HREF)} />
        )}
      </Dialog>
    </div>
  );
}
