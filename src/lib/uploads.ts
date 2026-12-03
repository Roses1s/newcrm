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
