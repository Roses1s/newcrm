// Акцентный цвет интерфейса (как в макете): лаванда, фиолет, изумруд.
// Выбор хранится в cookie, чтобы сервер сразу отдавал страницу в нужном цвете.

export const ACCENT_COOKIE = "crm-accent";

export const ACCENTS = [
  { key: "lavender", label: "Лаванда", swatch: "linear-gradient(135deg, #7c5cfc, #a78bfa)" },
  { key: "violet", label: "Фиолет", swatch: "linear-gradient(135deg, #8b5cf6, #ec4899)" },
  { key: "emerald", label: "Изумруд", swatch: "linear-gradient(135deg, #0d9488, #22c55e)" },
] as const;

export type Accent = (typeof ACCENTS)[number]["key"];

export function parseAccent(value: string | undefined | null): Accent {
  return ACCENTS.some((a) => a.key === value) ? (value as Accent) : "lavender";
}

/** Смена акцента в браузере: атрибут на <html> + cookie на год. */
export function applyAccent(accent: Accent): void {
  document.documentElement.dataset.accent = accent;
  document.cookie = `${ACCENT_COOKIE}=${accent}; path=/; max-age=31536000; samesite=lax`;
}
