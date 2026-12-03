import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Форматирует ISO-строку в локализованную дату/время (ru-RU). */
export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ru-RU", {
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
