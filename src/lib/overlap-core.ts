// Пересечения карточек (0.19.0): как сравниваются ИНН, телефон и e-mail.
// Чистые функции без базы — для сервера, браузера и unit-тестов.

/** ИНН для сравнения: только цифры, 10 или 12 — иначе null (неполный не ищем). */
export function innKey(value: string | null | undefined): string | null {
  const d = (value ?? "").replace(/\D/g, "");
  return d.length === 10 || d.length === 12 ? d : null;
}

/**
 * Телефон для сравнения: последние 10 цифр — «+7 (900) 123-45-67» =
 * «89001234567» = «900 123 45 67». Меньше 10 цифр — null (не ищем).
 */
export function phoneKey(value: string | null | undefined): string | null {
  const d = (value ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

/** Значение колонки Lead.phoneKey (0.19.6): ключ телефона или "" (цифр меньше 10). */
export function storedPhoneKey(value: string | null | undefined): string {
  return phoneKey(value) ?? "";
}

/** E-mail для сравнения: без пробелов и регистра; без «@» — null. */
export function emailKey(value: string | null | undefined): string | null {
  const e = (value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(e) ? e : null;
}

export type OverlapKeys = { inn: string | null; phone: string | null; email: string | null };

/** Ключи всех трёх полей (null — поле не проверяется). */
export function overlapKeys(input: { inn?: string | null; phone?: string | null; email?: string | null }): OverlapKeys {
  return { inn: innKey(input.inn), phone: phoneKey(input.phone), email: emailKey(input.email) };
}
