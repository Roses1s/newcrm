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

/** Сегодня «YYYY-MM-DD» по времени CRM (одинаково на сервере и в браузере). */
export function todayKey(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });
}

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

/** Форматирует сумму в рублях: «145 000», с копейками — «1 234,5». */
export function formatMoney(amount: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(amount);
}

// --- Деньги -----------------------------------------------------------------
// Ставки хранятся в БД как DECIMAL(12,2). В расчётах суммы складываются
// в копейках (целые числа), чтобы не было ошибок вида 0,1 + 0,2 = 0,30000000000000004.

/** Рубли → копейки (целое число). */
export function toKopecks(rub: number): number {
  return Math.round(rub * 100);
}

/** Копейки → рубли. */
export function fromKopecks(kop: number): number {
  return kop / 100;
}

/** Точная разность двух сумм в рублях. */
export function subtractMoney(a: number, b: number): number {
  return fromKopecks(toKopecks(a) - toKopecks(b));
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
  return subtractMoney(o.clientRate, o.carrierRate);
}
