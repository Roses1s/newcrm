import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { dadata } from "@/lib/dadata";
import type { DadataSuggestion } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Подсказки DaData для полей города (0.18.2) — только вошедшим. Браузер
// спрашивает наш сервер, сервер — DaData со своим ключом (ключ в ответ не
// попадает). `enabled: false` — ключа нет, браузер больше не спрашивает.
export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, error: "Не авторизован" }, { status: 401 });
  const client = dadata();
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const items: DadataSuggestion[] = client.enabled
    ? (await client.suggestCities(q)).map(({ fiasId, name, region, kind }) => ({ fiasId, name, region, kind }))
    : [];
  return NextResponse.json({ ok: true, enabled: client.enabled, items }, { headers: { "Cache-Control": "no-store" } });
}
