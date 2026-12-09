// Журнал удалений (0.19.10): кто, что и когда удалил — одной строкой в логе
// приложения (`docker compose logs app | grep "AUDIT:"`). Дата и время — у
// строки лога Docker (с флагом -t) и в самой строке (UTC).
// Пишется ПОСЛЕ успешного удаления; ошибка записи журнала действие не ломает.
import "server-only";
import { getSession } from "@/lib/auth";

type Detail = string | number | boolean | null | undefined;

/** Пример: `AUDIT: 2026-12-03T10:15:00.000Z | удалён лид | admin@detroid.ru (ADMIN) | id="…" company="ООО «Ромашка»"`. */
export async function audit(action: string, details: Record<string, Detail> = {}): Promise<void> {
  try {
    const s = await getSession().catch(() => null);
    const who = s ? `${s.email} (${s.role})` : "?";
    const parts = Object.entries(details)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`);
    console.log(`AUDIT: ${new Date().toISOString()} | ${action} | ${who}${parts.length ? ` | ${parts.join(" ")}` : ""}`);
  } catch {
    // журнал не должен мешать удалению
  }
}
