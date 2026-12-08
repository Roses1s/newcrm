"use server";

// Справочник городов (0.18.0): подсказки в полях города. Общий для всех.

import { getSession } from "@/lib/auth";
import { getCityOptions } from "@/lib/cities-data";
import type { CityOption } from "@/lib/types";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Города справочника для подсказок (загружаются при первом фокусе поля). */
export async function listCityOptions(): Promise<Result<{ cities: CityOption[] }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Не авторизован" };
  return { ok: true, cities: await getCityOptions() };
}
