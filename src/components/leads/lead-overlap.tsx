"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { checkLeadOverlap } from "@/actions/leads";
import { safe } from "@/lib/safe-action";
import { overlapKeys } from "@/lib/overlap-core";
import { cn, formatDateShort } from "@/lib/utils";
import type { LeadOverlap } from "@/lib/types";

const DEBOUNCE_MS = 400;

/**
 * Пересечения карточки (0.19.0): другие лиды с тем же ИНН (полным), телефоном
 * (последние 10 цифр) или e-mail. Проверка — после паузы в наборе; пока
 * ответ не пришёл или ввод изменился — пусто. `exceptId` — сам лид.
 */
export function useLeadOverlaps(
  input: { inn: string; phone: string; email: string },
  exceptId?: string,
): LeadOverlap[] {
  const keys = overlapKeys(input);
  const sig = keys.inn || keys.phone || keys.email ? JSON.stringify(keys) : "";
  const [got, setGot] = useState<{ sig: string; overlaps: LeadOverlap[] }>({ sig: "", overlaps: [] });
  useEffect(() => {
    if (!sig) return;
    let alive = true;
    const timer = setTimeout(() => {
      void safe(checkLeadOverlap)(JSON.parse(sig), exceptId ?? null).then((res) => {
        if (alive && res.ok) setGot({ sig, overlaps: res.overlaps });
      });
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [sig, exceptId]);
  return sig && got.sig === sig ? got.overlaps : [];
}

const WHAT: Record<LeadOverlap["field"], string> = { inn: "Этот ИНН", phone: "Этот телефон", email: "Этот e-mail" };

/**
 * Плашка под полем: чей это лид — название, менеджер, этап, последняя заявка;
 * свой (у Admin — любой) можно открыть. ИНН — красная (второй лид с ним
 * создать и сохранить нельзя), телефон и e-mail — жёлтое предупреждение.
 * Лид в отказе (0.19.1): «В отказе (причина) — Взять себе» (ссылка на карточку,
 * там кнопка «Взять себе»).
 */
export function OverlapNotice({
  overlaps,
  field,
  blockText,
  className,
}: {
  overlaps: LeadOverlap[];
  field: LeadOverlap["field"];
  /** Последняя строка (ИНН): «Второй лид с этим ИНН создать нельзя» и т. п. */
  blockText?: string | null;
  className?: string;
}) {
  const list = overlaps.filter((o) => o.field === field);
  if (!list.length) return null;
  const isInn = field === "inn";
  return (
    <div
      role="status"
      data-overlap={field}
      className={cn(
        "space-y-1 rounded-lg px-3 py-2 text-xs",
        isInn ? "bg-destructive/10 text-destructive" : "bg-warn-soft text-warn",
        className,
      )}
    >
      {list.map((o) => (
        <p key={o.leadId} data-overlap-lead={o.leadId}>
          {WHAT[field]} уже есть{list.length > 1 ? "" : ":"} <b className="font-semibold">{o.company}</b>
          {" — "}
          {o.refusalReason !== null ? (
            <span data-overlap-refused>В отказе ({o.refusalReason})</span>
          ) : o.own ? (
            "ваш лид"
          ) : o.managerName ? (
            `менеджер ${o.managerName}`
          ) : (
            "без менеджера"
          )}
          {o.stageName ? `, этап «${o.stageName}»` : ""}
          {o.lastOrderAt ? `, последняя заявка ${formatDateShort(o.lastOrderAt)}` : ""}
          {o.refusalReason !== null ? (
            <>
              {" — "}
              <Link href={`/leads/${o.leadId}`} className="font-semibold underline underline-offset-2" target="_blank" data-overlap-take>
                Взять себе
              </Link>
            </>
          ) : o.canOpen && (
            <>
              {" · "}
              <Link href={`/leads/${o.leadId}`} className="font-semibold underline underline-offset-2" target="_blank">
                Открыть
              </Link>
            </>
          )}
        </p>
      ))}
      {blockText && <p className="font-semibold">{blockText}</p>}
    </div>
  );
}
