import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { MAX_UPLOAD_BYTES } from "@/lib/constants";
import { ATTACHMENT_SELECT, toAttachmentDTO } from "@/lib/lead-feed";
import { removeAttachmentFiles, saveAttachmentFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

/** Безопасное имя файла для показа: без путей и управляющих символов. */
function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (clean || "файл").slice(0, 200);
}

/** Как часто искать брошенные файлы (не при каждой загрузке). */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
let lastCleanupAt = 0;

/**
 * Неотправленные файлы старше суток удаляем (загрузили, но не нажали «Лог»).
 * Запускается после загрузки файла, но не чаще раза в час.
 */
async function cleanupStale() {
  const now = Date.now();
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = now;
  const stale = await prisma.attachment.findMany({
    where: { commentId: null, createdAt: { lt: new Date(now - 24 * 3600 * 1000) } },
    select: { id: true },
    take: 100,
  });
  if (stale.length === 0) return;
  const ids = stale.map((a) => a.id);
  await prisma.attachment.deleteMany({ where: { id: { in: ids } } });
  await removeAttachmentFiles(ids);
}

/**
 * Загрузка файла в чаттер лида или его заявки (multipart/form-data, поле
 * «file», необязательное «orderId»).
 * Файл сохраняется «черновиком» и прикрепляется к записи при нажатии «Лог».
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const params = await ctx.params;
  const session = await getSession();
  if (!session) return fail("Не авторизован", 401);

  const lead = await prisma.lead.findUnique({
    where: { id: params.id },
    select: { id: true, assignedManagerId: true },
  });
  if (!lead) return fail("Лид не найден", 404);
  // Лид в отказе (0.19.1): файлы — только в чаттер его заявок и только Admin
  // (запись в чаттер лида всё равно не пройдёт — addComment).
  if (session.role !== "ADMIN" && lead.assignedManagerId !== session.userId) {
    return fail("Нет доступа к этому лиду", 403);
  }

  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) {
    return fail("Файл больше 10 МБ", 413);
  }

  let file: File | null = null;
  let orderId: string | null = null;
  try {
    const form = await req.formData();
    const value = form.get("file");
    if (value && typeof value !== "string") file = value as File;
    // Файл в чаттер заявки (0.13) — заявка должна принадлежать этому лиду.
    const ord = form.get("orderId");
    if (typeof ord === "string" && ord) orderId = ord;
  } catch {
    return fail("Не удалось прочитать файл", 400);
  }
  if (orderId) {
    const order = await prisma.order.findFirst({ where: { id: orderId, leadId: lead.id }, select: { id: true } });
    if (!order) return fail("Заявка не найдена", 404);
  }
  if (!file) return fail("Файл не выбран", 400);
  if (file.size === 0) return fail("Файл пустой", 400);
  if (file.size > MAX_UPLOAD_BYTES) return fail("Файл больше 10 МБ", 413);

  const data = new Uint8Array(await file.arrayBuffer());
  const created = await prisma.attachment.create({
    data: {
      leadId: lead.id,
      orderId,
      uploadedById: session.userId,
      fileName: cleanFileName(file.name),
      mimeType: (file.type || "application/octet-stream").slice(0, 100),
      size: data.byteLength,
    },
    select: ATTACHMENT_SELECT,
  });

  try {
    await saveAttachmentFile(created.id, data);
  } catch (e) {
    await prisma.attachment.delete({ where: { id: created.id } }).catch(() => {});
    console.error("Ошибка записи файла:", e);
    return fail("Не удалось сохранить файл на сервере", 500);
  }

  cleanupStale().catch(() => {});
  return NextResponse.json({ ok: true, attachment: toAttachmentDTO(created) });
}
