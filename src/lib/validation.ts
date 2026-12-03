// Общие проверки пользовательского ввода (используются на сервере).

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72; // предел bcrypt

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
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Пароль слишком длинный (максимум ${MAX_PASSWORD_LENGTH} символа)`;
  }
  return null;
}
