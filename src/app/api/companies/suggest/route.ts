import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { dadata } from "@/lib/dadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Подсказки компаний DaData (0.18.3) для полей «Компания», «ИНН» лида и
// перевозчика — только вошедшим. Ключ DaData знает только сервер.
// `enabled: false` — ключа нет, браузер больше не спрашивает.
export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, error: "Не авторизован" }, { status: 401 });
  const client = dadata();
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const items = client.enabled ? await client.suggestCompanies(q) : [];
  return NextResponse.json({ ok: true, enabled: client.enabled, items }, { headers: { "Cache-Control": "no-store" } });
}
