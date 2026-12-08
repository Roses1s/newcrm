import { getOrderStatusMeta } from "@/lib/constants";
import { fromKopecks, toKopecks } from "@/lib/utils";
import { totalMargin } from "@/lib/order-money";
import type { OrderDTO, OrderStatus } from "@/lib/types";

/** «all» — все, «active» — в работе (машина ещё не выгрузилась), либо конкретный статус. */
export type StatusFilter = "all" | "active" | OrderStatus;

/** Фильтр заявок: поиск (поле в шапке, 0.14) и статус. Фильтр по датам убран в 0.14. */
export interface OrderFilters {
  query: string;
  status: StatusFilter;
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
    if (words.length === 0) return true;
    const stops = [...o.loadingStops, ...o.unloadingStops];

    // «12» или «№12» — номер заявки.
    if (/^\d+$/.test(query) && String(o.number) === query) return true;
    // Телефоны — по цифрам.
    if (
      queryDigits.length >= 3 &&
      [o.client.phone, o.driverPhone ?? "", o.carrierContact ?? "", o.carrierInn ?? "", ...stops.map((x) => x.contact ?? "")].some(
        (p) => digits(p).includes(queryDigits),
      )
    ) {
      return true;
    }

    const haystack = [
      String(o.number),
      o.client.company,
      o.client.contactName,
      o.client.phone,
      // Точки маршрута (0.15.0): города, улицы, ответственные.
      ...stops.flatMap((x) => [x.city, x.street, x.contact]),
      o.cargo,
      o.vehicleType,
      o.carrierName,
      o.carrierInn,
      o.carrierContact,
      o.carrierEmail,
      o.driverName,
      o.driverPhone,
      o.vehiclePlate,
      o.hasTrailer ? o.trailerPlate : null,
      o.manager?.name,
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
  /** «Всего» — сумма цен заказчика (с налогом). */
  turnover: number;
  /** Маржа (после НДС и издержек 25 %) по заявкам, где указаны обе ставки. */
  margin: number;
}

export function computeTotals(orders: OrderDTO[]): OrderTotals {
  // «Всего» — в копейках (точно); маржа — по правилу реестра «по месяцам»
  // (0.16.0): итог каждого месяца округляется, итоги месяцев складываются.
  let turnover = 0;
  for (const o of orders) turnover += toKopecks(o.clientRate ?? 0);
  return { count: orders.length, turnover: fromKopecks(turnover), margin: totalMargin(orders) };
}

/** Число из поля ввода: «250 000», «1,5». Пусто — null, мусор — NaN. */
export function parseNumberInput(value: string): number | null {
  const clean = value.replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (clean === "") return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : Number.NaN;
}
