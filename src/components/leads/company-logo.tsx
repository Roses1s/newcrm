"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Camera, ImageUp, Loader2, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { trackSave } from "@/lib/save-state";
import { cn } from "@/lib/utils";

/** Допустимые картинки и размер — как на сервере (`/api/leads/[id]/logo`). */
const ACCEPT = "image/png,image/jpeg,image/webp";
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Аватар компании (0.14.2) для канбана и «Клиентов»: показывается, только если
 * загружен. Размер — классами (`className`).
 */
export function CompanyLogo({ url, className }: { url: string | null; className?: string }) {
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      className={cn("shrink-0 rounded-md border bg-card object-cover", className)}
      data-company-logo
    />
  );
}

/**
 * Аватар в шапке страницы лида: клик — загрузить картинку (PNG, JPG, WebP до
 * 2 МБ); если аватар уже есть — меню «Заменить» / «Удалить».
 */
export function CompanyLogoEditor({ leadId, url: initial }: { leadId: string; url: string | null }) {
  const router = useRouter();
  const [url, setUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setUrl(initial), [initial]);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  async function send(method: "POST" | "DELETE", body?: FormData) {
    setBusy(true);
    setError(null);
    const res = await trackSave(async () => {
      try {
        const r = await fetch(`/api/leads/${leadId}/logo`, { method, body });
        const data = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; logoUrl?: string | null } | null;
        if (!r.ok || !data?.ok) return { ok: false, error: data?.error || "Не удалось сохранить аватар" };
        return { ok: true, logoUrl: data.logoUrl ?? null };
      } catch {
        return { ok: false, error: "Нет связи с сервером" };
      }
    });
    setBusy(false);
    if (!res.ok) {
      setError(("error" in res && res.error) || "Не удалось сохранить аватар");
      return;
    }
    setUrl(("logoUrl" in res && res.logoUrl) || null);
    router.refresh();
  }

  function onFile(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) {
      setError("Нужна картинка PNG, JPG или WebP");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Картинка больше 2 МБ");
      return;
    }
    const fd = new FormData();
    fd.append("file", file);
    void send("POST", fd);
  }

  const pick = () => inputRef.current?.click();
  const box = "group relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[0.875rem]";
  const face = url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-full w-full object-cover" data-company-logo />
  ) : (
    <Building2 className="h-6 w-6" strokeWidth={1.8} />
  );
  const overlay = (
    <span
      className={cn(
        "absolute inset-0 grid place-items-center bg-black/45 text-white transition-opacity",
        busy ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
      )}
      aria-hidden
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
    </span>
  );

  return (
    <div className="relative shrink-0" data-company-logo-editor>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => onFile(e.target.files?.[0])}
        data-company-logo-input
      />
      {url ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={busy}
              title="Аватар компании"
              aria-label="Аватар компании"
              className={cn(box, "border bg-card")}
            >
              {face}
              {overlay}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-[11rem]">
            <DropdownMenuItem onSelect={pick}>
              <ImageUp className="h-3.5 w-3.5" />
              Заменить аватар
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => void send("DELETE")}
              className="text-destructive focus:bg-destructive-soft focus:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Удалить аватар
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <button
          type="button"
          onClick={pick}
          disabled={busy}
          title="Загрузить аватар компании"
          aria-label="Загрузить аватар компании"
          className={cn(box, "bg-primary-soft text-primary")}
        >
          {face}
          {overlay}
        </button>
      )}
      {error && (
        <p
          role="alert"
          className="absolute left-0 top-full z-20 mt-1.5 w-max max-w-[16rem] rounded-lg border bg-popover px-2.5 py-1.5 text-xs font-medium text-destructive shadow-md"
        >
          {error}
        </p>
      )}
    </div>
  );
}
