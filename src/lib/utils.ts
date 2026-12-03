import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Часовой пояс CRM. Фиксирован, чтобы время одинаково выводилось на сервере
 * и в браузере (иначе React ругается на расхождение при гидратации).
 */
export const APP_TIME_ZONE = "Europe/Moscow";

/** Форматирует ISO-строку в локализованную дату/время (ru-RU, МСК). */
export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ru-RU", {
      timeZone: APP_TIME_ZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

/** Форматирует число как сумму в рублях (без копеек). */
export function formatMoney(amount: number): string {
  return new Intl.NumberFormat("ru-RU").format(amount);
}

/** Дата без времени: "2026-12-03" → "03.12.2026". */
export function formatDay(day: string | null | undefined): string {
  if (!day) return "—";
  const [y, m, d] = day.split("-");
  return y && m && d ? `${d}.${m}.${y}` : day;
}

/** Маржа заявки — только если указаны обе ставки. */
export function orderMargin(o: {
  clientRate: number | null;
  carrierRate: number | null;
}): number | null {
  if (o.clientRate == null || o.carrierRate == null) return null;
  return o.clientRate - o.carrierRate;
}
