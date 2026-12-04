"use client";

// Индикатор «✓ Сохранено» в шапке страницы лида: поля карточки, теги и
// этапы сохраняются сразу, а шапка показывает состояние последнего сохранения.

import { useEffect, useState } from "react";

export type SaveState = "idle" | "saving" | "saved" | "error";

const EVENT = "crm:lead-save";

/** Событие «открыть форму новой заявки» (кнопка у полосы этапов на странице лида). */
export const CREATE_ORDER_EVENT = "crm:create-order";

export function emitSave(state: SaveState) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: state }));
}

/** Обёртка для сохранения: «Сохранение…» → «Сохранено» или ошибка. */
export async function trackSave<R extends { ok: boolean }>(run: () => Promise<R>): Promise<R> {
  emitSave("saving");
  const res = await run();
  emitSave(res.ok ? "saved" : "error");
  return res;
}

export function useSaveState(): SaveState {
  const [state, setState] = useState<SaveState>("idle");
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<SaveState>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return state;
}
