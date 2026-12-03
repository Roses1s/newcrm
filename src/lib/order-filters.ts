import { getOrderStatusMeta } from "@/lib/constants";
import { orderMargin } from "@/lib/utils";
import type { OrderDTO, OrderStatus } from "@/lib/types";

/** «all» — все, «active» — в работе (не оплачены и не отменены), либо конкретный статус. */
export type StatusFilter = "all" | "active" | OrderStatus;

export interface OrderFilters {
  query: string;
  status: StatusFilter;
  /** Дата загрузки «с» / «по» (YYYY-MM-DD, пусто — без ограничения). */
  dateFrom: string;
  dateTo: string;
}

export const EMPTY_ORDER_FILTERS: OrderFilters = {
  query: "",
  status: "all",
  dateFrom: "",
  dateTo: "",
};

export function hasActiveOrderFilters(f: OrderFilters): boolean {
  return f.query.trim() !== "" || f.status !== "all" || f.dateFrom !== "" || f.dateTo !== "";
}

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

export function matchesStatus(order: OrderDTO, status: StatusFilter): boolean {
  if (status === "all") return true;
  if (status === "active") return getOrderStatusMeta(order.status).active;
  return order.status === status;
}

/** Предикат фильтрации заявок. Статус проверяется отдельно (для счётчиков). */
export function createOrderMatcher(
  f: Omit<OrderFilters, "status">,
): (order: OrderDTO) => boolean {
  const query = f.query.trim().toLowerCase().replace(/^№\s*/, "");
  const words = query.split(/\s+/).filter(Boolean);
  const queryDigits = digits(query);

  return (o) => {
    if (f.dateFrom || f.dateTo) {
      if (!o.loadingDate) return false;
      if (f.dateFrom && o.loadingDate < f.dateFrom) return false;
      if (f.dateTo && o.loadingDate > f.dateTo) return false;
    }
    if (words.length === 0) return true;

    // «12» или «№12» — номер заявки.
    if (/^\d+$/.test(query) && String(o.number) === query) return true;
    // Телефоны — по цифрам.
    if (
      queryDigits.length >= 3 &&
      [o.client.phone, o.driverPhone ?? ""].some((p) => digits(p).includes(queryDigits))
    ) {
      return true;
    }

    const haystack = [
      String(o.number),
      o.client.company,
      o.client.contactName,
      o.client.phone,
      o.loadingAddress,
      o.unloadingAddress,
      o.cargo,
      o.vehicleType,
      o.carrierName,
      o.driverName,
      o.driverPhone,
      o.vehiclePlate,
      o.manager.name,
      o.comment,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return words.every((w) => haystack.includes(w));
  };
}

export interface OrderTotals {
  count: number;
  /** Сумма ставок клиента (без отменённых). */
  turnover: number;
  /** Маржа по заявкам, где указаны обе ставки (без отменённых). */
  margin: number;
}

export function computeTotals(orders: OrderDTO[]): OrderTotals {
  let turnover = 0;
  let margin = 0;
  for (const o of orders) {
    if (o.status === "CANCELLED") continue;
    turnover += o.clientRate ?? 0;
    margin += orderMargin(o) ?? 0;
  }
  return { count: orders.length, turnover, margin };
}

/** Делит маршрут лида «Москва → Казань» на «откуда» и «куда» (для автозаполнения). */
export function splitRoute(route: string | null | undefined): { from: string; to: string } {
  if (!route) return { from: "", to: "" };
  const parts = route.split(/\s*(?:→|->|—|–|\s-\s)\s*/).filter(Boolean);
  if (parts.length >= 2) return { from: parts[0], to: parts[parts.length - 1] };
  return { from: route.trim(), to: "" };
}

/** Число из поля ввода: «250 000», «1,5». Пусто — null, мусор — NaN. */
export function parseNumberInput(value: string): number | null {
  const clean = value.replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (clean === "") return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : Number.NaN;
}
