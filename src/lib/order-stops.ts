// Точки маршрута заявки (0.15.0): общие лимиты и подписи — для сервера и
// браузера (без серверных импортов).

import type { OrderStopKind } from "@/lib/types";

/** Сколько точек одного вида (загрузки или выгрузки) можно добавить. */
export const MAX_STOPS_PER_KIND = 10;

/** Длина полей точки. */
export const STOP_LIMITS = { city: 100, street: 300, contact: 300 } as const;

export const STOP_KINDS: OrderStopKind[] = ["LOADING", "UNLOADING"];

/** Подписи для интерфейса и сообщений об ошибках. */
export const STOP_LABELS: Record<OrderStopKind, { city: string; street: string; contact: string; add: string; title: string }> = {
  LOADING: {
    title: "Загрузка",
    city: "Город загрузки",
    street: "Улица загрузки",
    contact: "Ответственный на загрузке",
    add: "Добавить город загрузки",
  },
  UNLOADING: {
    title: "Выгрузка",
    city: "Город выгрузки",
    street: "Улица выгрузки",
    contact: "Ответственный на выгрузке",
    add: "Добавить город выгрузки",
  },
};

/** Точка одной строкой: «Москва, Складская 1» (пустые части пропускаются). */
export function formatStop(stop: { city: string | null; street?: string | null } | undefined): string {
  if (!stop) return "—";
  return [stop.city, stop.street].filter((x) => x && x.trim()).join(", ") || "—";
}

/**
 * Маршрут для списка заявок: первый город загрузки → первый город выгрузки,
 * плюс сколько ещё точек (обоих видов) не поместилось: «Москва → Тула», +1.
 */
export function routeSummary(o: {
  loadingStops: { city: string | null }[];
  unloadingStops: { city: string | null }[];
}): { from: string; to: string; extra: number } {
  return {
    from: o.loadingStops[0]?.city?.trim() || "—",
    to: o.unloadingStops[0]?.city?.trim() || "—",
    extra: Math.max(0, o.loadingStops.length - 1) + Math.max(0, o.unloadingStops.length - 1),
  };
}
