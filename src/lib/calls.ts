// «Звонки» (0.17.0): группы по дате следующего звонка и быстрый перенос.
// Чистые функции без БД — используются и на сервере, и в браузере
// (проверяются в tests/unit/calls.test.ts). Дни — строки «YYYY-MM-DD» по
// времени CRM (Челябинск, см. todayKey в utils.ts).

export type CallGroup = "overdue" | "today" | "tomorrow" | "week" | "later";

/** Порядок и подписи групп на странице «Звонки». */
export const CALL_GROUPS: { key: CallGroup; label: string }[] = [
  { key: "overdue", label: "Просрочено" },
  { key: "today", label: "Сегодня" },
  { key: "tomorrow", label: "Завтра" },
  { key: "week", label: "На этой неделе" },
  { key: "later", label: "Позже" },
];

/** День + n дней: addDays("2026-12-31", 1) → «2027-01-01». */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Воскресенье недели дня (неделя — с понедельника по воскресенье). */
export function weekEnd(day: string): string {
  const dow = new Date(`${day}T00:00:00.000Z`).getUTCDay(); // 0 — воскресенье
  return addDays(day, dow === 0 ? 0 : 7 - dow);
}

/**
 * Группа звонка: просрочен, сегодня, завтра, до конца этой недели (после
 * завтра, по воскресенье), позже. В воскресенье «Завтра» — уже следующая
 * неделя, а группа «На этой неделе» пуста.
 */
export function callGroup(day: string, today: string): CallGroup {
  if (day < today) return "overdue";
  if (day === today) return "today";
  if (day === addDays(today, 1)) return "tomorrow";
  if (day <= weekEnd(today)) return "week";
  return "later";
}

/** Сколько дней просрочен звонок (0 — не просрочен). */
export function overdueDays(day: string, today: string): number {
  if (day >= today) return 0;
  const ms = new Date(`${today}T00:00:00.000Z`).getTime() - new Date(`${day}T00:00:00.000Z`).getTime();
  return Math.round(ms / 86_400_000);
}

/** «1 день», «3 дня», «5 дней». */
export function daysWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} день`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} дня`;
  return `${n} дней`;
}

/** Быстрый перенос звонка: дни от СЕГОДНЯ (а не от старой даты). */
export const CALL_SHIFTS: { days: number; label: string; title: string }[] = [
  { days: 1, label: "Завтра", title: "Перенести звонок на завтра" },
  { days: 3, label: "+3 дня", title: "Перенести звонок на 3 дня от сегодня" },
  { days: 7, label: "+неделя", title: "Перенести звонок на неделю от сегодня" },
];
