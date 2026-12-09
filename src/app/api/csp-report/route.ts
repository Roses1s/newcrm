import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Отчёты о нарушениях Content-Security-Policy (0.19.5, режим Report-Only):
// браузер присылает их сам, без cookie. Пишем в лог короткую строку «CSP: …».
// Адрес открыт без входа, поэтому: тело — не больше 16 КБ, в лог — не больше
// LOG_PER_HOUR строк в час (остальное молча отбрасываем), только нужные поля.

const MAX_BODY = 16 * 1024;
const LOG_PER_HOUR = 60;

const state = ((globalThis as { __cspReports?: { hour: number; count: number } }).__cspReports ??= { hour: 0, count: 0 });

/** Поле отчёта строкой, без переводов строк и не длиннее 200 символов. */
function field(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\r\n\t]+/g, " ").slice(0, 200) : "";
}

/** Поддерживаем оба формата: report-uri ({"csp-report": {...}}) и Reporting API ([{type, body}]). */
function extract(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) {
    return json
      .map((r) => (r && typeof r === "object" ? (r as { body?: unknown }).body : null))
      .filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
      .slice(0, 10);
  }
  if (json && typeof json === "object") {
    const r = (json as { "csp-report"?: unknown })["csp-report"];
    if (r && typeof r === "object") return [r as Record<string, unknown>];
  }
  return [];
}

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return new NextResponse(null, { status: 413 });
  let text: string;
  try {
    text = await req.text();
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (text.length > MAX_BODY) return new NextResponse(null, { status: 413 });

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  const hour = Math.floor(Date.now() / 3_600_000);
  if (state.hour !== hour) {
    state.hour = hour;
    state.count = 0;
  }
  for (const r of extract(json)) {
    if (state.count >= LOG_PER_HOUR) break;
    state.count += 1;
    const directive = field(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"]);
    const blocked = field(r["blocked-uri"] ?? r.blockedURL);
    const page = field(r["document-uri"] ?? r.documentURL);
    const source = field(r["source-file"] ?? r.sourceFile);
    console.warn(`CSP: ${directive || "?"} blocked=${blocked || "?"} page=${page || "?"}${source ? ` source=${source}` : ""}`);
  }
  return new NextResponse(null, { status: 204 });
}
