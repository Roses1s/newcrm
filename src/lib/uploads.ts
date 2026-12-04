// Хранение файлов чаттера на диске. Только для сервера.
// В Docker папка UPLOAD_DIR — отдельный volume (см. docker-compose.yml).

import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads");

/** Путь к файлу по id вложения (имя файла пользователя на диске не используется). */
export function attachmentPath(id: string): string {
  // id — cuid из БД; на всякий случай оставляем только безопасные символы.
  return path.join(UPLOAD_DIR, id.replace(/[^a-zA-Z0-9_-]/g, ""));
}

export async function saveAttachmentFile(id: string, data: Uint8Array): Promise<void> {
  await mkdir(UPLOAD_DIR, { recursive: true });
  await writeFile(attachmentPath(id), data);
}

/** Удаляет файлы с диска (ошибки игнорируются — файла могло уже не быть). */
export async function removeAttachmentFiles(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => rm(attachmentPath(id), { force: true }).catch(() => {})));
}

// --- Аватары компаний (0.14.2) ---------------------------------------------

/** Максимальный размер аватара компании. */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** Путь к аватару компании по ключу (ключ — случайный hex из БД). */
export function logoPath(key: string): string {
  return path.join(UPLOAD_DIR, "logos", key.replace(/[^a-f0-9]/g, ""));
}

export async function saveLogoFile(key: string, data: Uint8Array): Promise<void> {
  await mkdir(path.join(UPLOAD_DIR, "logos"), { recursive: true });
  await writeFile(logoPath(key), data);
}

export async function removeLogoFile(key: string | null | undefined): Promise<void> {
  if (key) await rm(logoPath(key), { force: true }).catch(() => {});
}

/** Тип картинки по первым байтам (PNG, JPEG, WebP) — расширению и MIME не верим. */
export function sniffImage(data: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  const b = data;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (
    b.length >= 12 &&
    String.fromCharCode(b[0], b[1], b[2], b[3]) === "RIFF" &&
    String.fromCharCode(b[8], b[9], b[10], b[11]) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}
