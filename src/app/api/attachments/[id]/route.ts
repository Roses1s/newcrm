import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { attachmentPath, removeAttachmentFiles } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Эти типы безопасно показывать прямо в браузере; остальное — только скачивание. */
const INLINE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
]);

async function loadWithAccess(id: string, write = false) {
  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Не авторизован" }, { status: 401 }) };
  const att = await prisma.attachment.findUnique({
    where: { id },
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      commentId: true,
      uploadedById: true,
      orderId: true,
      lead: { select: { assignedManagerId: true } },
    },
  });
  // Чужой файл — как будто его нет. Файлы чаттера лида в отказе (0.19.1)
  // может смотреть любой (карточка открыта всем, только чтение); файлы его
  // заявок — только Admin.
  const own = !!att && (session.role === "ADMIN" || att.lead.assignedManagerId === session.userId);
  const refusedView = !!att && !write && att.lead.assignedManagerId === null && att.orderId === null;
  if (!att || (!own && !refusedView)) {
    return { error: NextResponse.json({ error: "Файл не найден" }, { status: 404 }) };
  }
  return { session, att };
}

/** Скачивание / просмотр файла. ?download=1 — всегда скачивать. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const params = await ctx.params;
  const res = await loadWithAccess(params.id);
  if ("error" in res) return res.error;
  const { att } = res;

  let data: Buffer;
  try {
    data = await readFile(attachmentPath(att.id));
  } catch {
    return NextResponse.json({ error: "Файл не найден на сервере" }, { status: 404 });
  }

  const forceDownload = new URL(req.url).searchParams.get("download") === "1";
  const inline = !forceDownload && INLINE_TYPES.has(att.mimeType);
  const type = INLINE_TYPES.has(att.mimeType) ? att.mimeType : "application/octet-stream";
  const asciiName = att.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");

  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": type === "text/plain" ? "text/plain; charset=utf-8" : type,
      "Content-Length": String(data.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(att.fileName)}`,
      "X-Content-Type-Options": "nosniff",
      // Встроенный просмотрщик PDF не работает в песочнице — для остального она включена.
      // Встроить файл во фрейм можно только на страницах CRM (просмотрщик, 0.15.3).
      ...(type === "application/pdf"
        ? { "Content-Security-Policy": "frame-ancestors 'self'" }
        : { "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'" }),
      // Не кэшируем: после потери доступа (лид передан другому менеджеру,
      // файл удалён) браузер не должен открывать файл из своего кэша.
      "Cache-Control": "private, no-store",
    },
  });
}

/** Удаление ещё не отправленного файла (крестик у файла в поле ввода). */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const params = await ctx.params;
  const res = await loadWithAccess(params.id, true);
  if ("error" in res) return res.error;
  const { session, att } = res;
  if (att.commentId || att.uploadedById !== session.userId) {
    return NextResponse.json({ error: "Этот файл уже в истории — удалить нельзя" }, { status: 400 });
  }
  await prisma.attachment.delete({ where: { id: att.id } });
  await removeAttachmentFiles([att.id]);
  return NextResponse.json({ ok: true });
}
