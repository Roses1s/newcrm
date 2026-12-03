// Общие проверки пользовательского ввода (используются на сервере).

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72; // предел bcrypt — в байтах UTF-8

/** Длина строки в байтах UTF-8 (русская буква — 2 байта). */
function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateEmail(email: string): string | null {
  if (!email) return "Укажите email";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Некорректный email";
  }
  return null;
}

export function validateName(name: string): string | null {
  if (name.length < 2) return "Имя должно содержать минимум 2 символа";
  if (name.length > 80) return "Имя слишком длинное (максимум 80 символов)";
  return null;
}

export function validatePassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Пароль должен быть не короче ${MIN_PASSWORD_LENGTH} символов`;
  }
  // bcrypt учитывает только первые 72 байта — остальное молча отбросил бы.
  if (utf8Length(password) > MAX_PASSWORD_LENGTH) {
    return "Пароль слишком длинный (максимум 72 латинских символа или 36 русских букв)";
  }
  return null;
}
