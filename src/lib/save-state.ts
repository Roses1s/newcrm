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

/** Сколько показывать «✓ Сохранено» после сохранения (затем плавно скрывается). */
export const SAVED_VISIBLE_MS = 2500;
const FADE_MS = 400;

/**
 * Состояние индикатора (0.14.2): до первого сохранения — ничего («idle»);
 * «Сохранение…» → «✓ Сохранено» на пару секунд → затухание («fading») → idle.
 * Ошибка «Не сохранено» остаётся до следующего сохранения.
 */
export function useSaveState(): SaveState | "fading" {
  const [state, setState] = useState<SaveState | "fading">("idle");
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<SaveState>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  useEffect(() => {
    if (state === "saved") {
      const t = setTimeout(() => setState((s) => (s === "saved" ? "fading" : s)), SAVED_VISIBLE_MS);
      return () => clearTimeout(t);
    }
    if (state === "fading") {
      const t = setTimeout(() => setState((s) => (s === "fading" ? "idle" : s)), FADE_MS);
      return () => clearTimeout(t);
    }
  }, [state]);
  return state;
}
