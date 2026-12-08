import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { leadLogoUrl } from "@/lib/mappers";
import { MAX_LOGO_BYTES, logoPath, removeLogoFile, saveLogoFile, sniffImage } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Аватар компании (0.14.2). Показ — любому вошедшему пользователю (как и
// название компании в «Клиентах»); загрузка и удаление — ответственному
// менеджеру и администратору.

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function revalidate(id: string) {
  revalidatePath("/leads");
  revalidatePath("/clients");
  revalidatePath(`/leads/${id}`);
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await getSession();
  if (!session) return fail("Не авторизован", 401);
  const lead = await prisma.lead.findUnique({ where: { id }, select: { logoKey: true, logoMime: true } });
  if (!lead?.logoKey || !lead.logoMime) return fail("Нет аватара", 404);
  let data: Buffer;
  try {
    data = await readFile(logoPath(lead.logoKey));
  } catch {
    return fail("Файл не найден на сервере", 404);
  }
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": lead.logoMime,
      "Content-Length": String(data.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      // В адресе — ключ файла (?v=…): новый аватар получает новый адрес.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

async function loadOwn(id: string) {
  const session = await getSession();
  if (!session) return { error: fail("Не авторизован", 401) };
  const lead = await prisma.lead.findUnique({
    where: { id },
    select: { id: true, assignedManagerId: true, logoKey: true },
  });
  if (!lead) return { error: fail("Лид не найден", 404) };
  // Лид в отказе (0.19.1) — только чтение, и для Admin.
  if (lead.assignedManagerId === null) return { error: fail("Лид в отказе — сначала нажмите «Взять себе»", 403) };
  if (session.role !== "ADMIN" && lead.assignedManagerId !== session.userId) {
    return { error: fail("Нет доступа к этому лиду", 403) };
  }
  return { lead };
}

/** Загрузка аватара: multipart/form-data, поле «file» — PNG, JPEG или WebP до 2 МБ. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const res = await loadOwn(id);
  if ("error" in res) return res.error;
  const { lead } = res;

  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_LOGO_BYTES + 64 * 1024) return fail("Картинка больше 2 МБ", 413);

  let file: File | null = null;
  try {
    const value = (await req.formData()).get("file");
    if (value && typeof value !== "string") file = value as File;
  } catch {
    return fail("Не удалось прочитать файл", 400);
  }
  if (!file || file.size === 0) return fail("Файл не выбран", 400);
  if (file.size > MAX_LOGO_BYTES) return fail("Картинка больше 2 МБ", 413);

  const data = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImage(data);
  if (!mime) return fail("Нужна картинка PNG, JPG или WebP", 400);

  const key = randomBytes(12).toString("hex");
  try {
    await saveLogoFile(key, data);
  } catch (e) {
    console.error("Ошибка записи аватара:", e);
    return fail("Не удалось сохранить файл на сервере", 500);
  }
  try {
    await prisma.lead.update({ where: { id: lead.id }, data: { logoKey: key, logoMime: mime } });
  } catch (e) {
    await removeLogoFile(key);
    throw e;
  }
  await removeLogoFile(lead.logoKey);
  revalidate(lead.id);
  return NextResponse.json({ ok: true, logoUrl: leadLogoUrl(lead.id, key) });
}

/** Удаление аватара. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const res = await loadOwn(id);
  if ("error" in res) return res.error;
  const { lead } = res;
  await prisma.lead.update({ where: { id: lead.id }, data: { logoKey: null, logoMime: null } });
  await removeLogoFile(lead.logoKey);
  revalidate(lead.id);
  return NextResponse.json({ ok: true, logoUrl: null });
}
