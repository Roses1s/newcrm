import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Часовой пояс CRM — время Челябинска (с 0.19.14; до этого — московское).
 * Фиксирован, чтобы время одинаково выводилось на сервере и в браузере (иначе
 * React ругается на расхождение при гидратации). По нему же — «сегодня»,
 * месяц заявки (итоги, план, аналитика) и время в чаттере.
 */
export const APP_TIME_ZONE = "Asia/Yekaterinburg";

/**
 * Смещение времени CRM от UTC в минутах: Челябинск — UTC+5 круглый год
 * (перехода на летнее время нет с 2014). Сверяется с APP_TIME_ZONE в unit-тесте.
 */
export const APP_TZ_OFFSET_MIN = 5 * 60;

/** Время момента «ЧЧ:ММ» по времени CRM: 2026-12-02T09:05Z → «14:05». */
export function timeKeyOf(at: Date | string): string {
  return new Date(at).toLocaleTimeString("sv-SE", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
}

/** Момент по дню «YYYY-MM-DD» и времени «ЧЧ:ММ[:СС.ммм]» CRM: («2026-12-02», «14:05») → 09:05Z. */
export function crmMoment(day: string, time: string): Date {
  const t = time.length === 5 ? `${time}:00.000` : time;
  return new Date(Date.parse(`${day}T${t}Z`) - APP_TZ_OFFSET_MIN * 60_000);
}

/** Сегодня «YYYY-MM-DD» по времени CRM (одинаково на сервере и в браузере). */
export function todayKey(): string {
  return dayKeyOf(new Date());
}

/** День момента «YYYY-MM-DD» по времени CRM: 2026-12-02T22:30Z → «2026-12-03». */
export function dayKeyOf(at: Date | string): string {
  return new Date(at).toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE });
}

/** Форматирует ISO-строку в локализованную дату/время (ru-RU, время CRM). */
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
  // Есть копейки — всегда две цифры («18 754,10»), целые рубли — без «,00».
  const hasKopecks = Math.round(Math.abs(amount) * 100) % 100 !== 0;
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: hasKopecks ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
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

/** Дата момента (ISO) по часовому поясу CRM: → "03.12.2026". */
export function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("ru-RU", {
      timeZone: APP_TIME_ZONE,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

/** Дата без времени: "2026-12-03" → "03.12.2026". */
export function formatDay(day: string | null | undefined): string {
  if (!day) return "—";
  const [y, m, d] = day.split("-");
  return y && m && d ? `${d}.${m}.${y}` : day;
}

/** Маржа заявки (0.14): прибыль без НДС минус издержки 25 %. См. order-money.ts. */
export { orderMargin } from "@/lib/order-money";
