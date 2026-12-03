"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  ArrowRight,
  Download,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Paperclip,
  Search,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { APP_TIME_ZONE, cn, formatDate } from "@/lib/utils";
import { MAX_ATTACHMENTS_PER_NOTE, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { addComment, deleteFeedItem, loadMoreFeed } from "@/actions/leads";
import { compareFeedItems } from "@/lib/feed-order";
import type { AttachmentDTO, FeedAuthor, FeedItem } from "@/lib/types";
import { safe } from "@/lib/safe-action";

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

const AVATAR_COLORS = [
  "bg-teal-600",
  "bg-stone-700",
  "bg-violet-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-emerald-600",
  "bg-lime-700",
  "bg-orange-600",
  "bg-fuchsia-600",
  "bg-pink-600",
];

/** Постоянный цвет аватара для сотрудника. */
function avatarColor(author: FeedAuthor): string {
  const key = author.id ?? author.name;
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function AuthorAvatar({ author, className }: { author: FeedAuthor; className?: string }) {
  const letter = author.name.trim().charAt(0).toUpperCase() || "?";
  return (
    <div
      className={cn(
        "flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-md text-sm font-semibold text-white",
        author.id ? avatarColor(author) : "bg-muted-foreground/60",
        className,
      )}
      aria-hidden
    >
      {letter}
    </div>
  );
}

function plural(n: number, forms: [string, string, string]): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
  return forms[2];
}

/** «2 месяца назад», «5 минут назад», «только что». */
function timeAgo(iso: string, now: number): string {
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  const min = Math.floor(sec / 60);
  if (min < 1) return "только что";
  if (min < 60) return `${min} ${plural(min, ["минуту", "минуты", "минут"])} назад`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} ${plural(hours, ["час", "часа", "часов"])} назад`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${plural(days, ["день", "дня", "дней"])} назад`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ${plural(months, ["месяц", "месяца", "месяцев"])} назад`;
  const years = Math.floor(days / 365);
  return `${years} ${plural(years, ["год", "года", "лет"])} назад`;
}

/** Заголовок дня: «7 сентября 2026 г.» (по московскому времени). */
function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("ru-RU", {
    timeZone: APP_TIME_ZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} МБ`;
}

function isImage(a: AttachmentDTO): boolean {
  return /^image\/(png|jpeg|gif|webp)$/.test(a.mimeType);
}

function matches(item: FeedItem, q: string): boolean {
  const parts: (string | null)[] = [item.author.name];
  if (item.kind === "note") {
    parts.push(item.text, ...item.attachments.map((a) => a.fileName));
  } else {
    parts.push(item.text);
    for (const c of item.changes) parts.push(c.field, c.from, c.to);
  }
  return parts.some((p) => p && p.toLowerCase().includes(q));
}

const EMOJI = ["👍", "👌", "🙏", "😊", "😂", "🔥", "✅", "❌", "⚠️", "📞", "📦", "🚚", "💰", "📅", "⏰", "❗"];

type Upload = {
  key: string;
  name: string;
  size: number;
  status: "uploading" | "done" | "error";
  attachment?: AttachmentDTO;
  error?: string;
};

// ---------------------------------------------------------------------------
// Чаттер
// ---------------------------------------------------------------------------

/** Чаттер лида в стиле Odoo: «Лог примечания», история изменений, файлы. */
export function LeadChatter({
  leadId,
  initialItems,
  initialHasMore = false,
  currentUser,
  isAdmin = false,
  className,
}: {
  leadId: string;
  initialItems: FeedItem[];
  /** Есть ли записи старше загруженных (кнопка «Показать ещё»). */
  initialHasMore?: boolean;
  currentUser: { id: string; name: string };
  /** Администратор может удалять любые записи. */
  isAdmin?: boolean;
  className?: string;
}) {
  // Новые записи, добавленные в этой вкладке (до обновления данных страницы).
  const [local, setLocal] = useState<FeedItem[]>([]);
  // Более старые записи, подгруженные кнопкой «Показать ещё».
  const [older, setOlder] = useState<FeedItem[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  // Удалённые в этой вкладке записи.
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [text, setText] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [expanded, setExpanded] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyFiles, setOnlyFiles] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // «N минут назад» обновляется раз в минуту.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  // Все записи, новые сверху (без дублей после обновления страницы).
  const items = useMemo(() => {
    const seen = new Set<string>();
    const all: FeedItem[] = [];
    for (const it of [...local, ...initialItems, ...older]) {
      if (seen.has(it.id) || removed.has(it.id)) continue;
      seen.add(it.id);
      all.push(it);
    }
    return all.sort(compareFeedItems);
  }, [local, initialItems, older, removed]);

  // Есть ли ещё не загруженные записи (после подгрузки — по ответу сервера).
  const hasMore = olderHasMore ?? initialHasMore;

  async function loadMore() {
    // Курсор — самая старая из загруженных с сервера записей.
    const loaded = [...initialItems, ...older].sort(compareFeedItems);
    const oldest = loaded[loaded.length - 1];
    if (!oldest || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    const res = await safe(loadMoreFeed)(leadId, { createdAt: oldest.createdAt, id: oldest.id });
    setLoadingMore(false);
    if (!res.ok || !res.items) {
      setMoreError(res.error ?? "Не удалось загрузить записи");
      return;
    }
    const more = res.items;
    setOlder((prev) => [...prev, ...more]);
    setOlderHasMore(res.hasMore ?? false);
  }

  async function removeItem(item: FeedItem): Promise<string | null> {
    const res = await safe(deleteFeedItem)(leadId, item.kind, item.id);
    if (!res.ok) return res.error ?? "Не удалось удалить запись";
    setRemoved((prev) => new Set(prev).add(item.id));
    return null;
  }

  const attachmentsCount = useMemo(
    () => items.reduce((n, it) => n + (it.kind === "note" ? it.attachments.length : 0), 0),
    [items],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (it) =>
        (!onlyFiles || (it.kind === "note" && it.attachments.length > 0)) &&
        (!q || matches(it, q)),
    );
  }, [items, query, onlyFiles]);

  // Группы по дням.
  const groups = useMemo(() => {
    const out: { day: string; items: FeedItem[] }[] = [];
    for (const it of visible) {
      const day = dayLabel(it.createdAt);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(it);
      else out.push({ day, items: [it] });
    }
    return out;
  }, [visible]);

  const uploading = uploads.some((u) => u.status === "uploading");
  const readyIds = uploads.filter((u) => u.status === "done").map((u) => u.attachment!.id);
  const canSend = !pending && !uploading && (text.trim() !== "" || readyIds.length > 0);

  // ----- файлы -----

  async function uploadFiles(files: FileList | File[]) {
    setError(null);
    const list = Array.from(files);
    if (uploads.length + list.length > MAX_ATTACHMENTS_PER_NOTE) {
      setError(`Не больше ${MAX_ATTACHMENTS_PER_NOTE} файлов в одной записи`);
      return;
    }
    for (const file of list) {
      const key = `${Date.now()}-${Math.random()}`;
      if (file.size > MAX_UPLOAD_BYTES) {
        setUploads((prev) => [
          ...prev,
          { key, name: file.name, size: file.size, status: "error", error: "больше 10 МБ" },
        ]);
        continue;
      }
      setUploads((prev) => [...prev, { key, name: file.name, size: file.size, status: "uploading" }]);
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch(`/api/leads/${leadId}/attachments`, { method: "POST", body: fd });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          const msg = res.status === 413 ? "больше 10 МБ" : data?.error ?? "ошибка загрузки";
          setUploads((prev) =>
            prev.map((u) => (u.key === key ? { ...u, status: "error", error: msg } : u)),
          );
        } else {
          setUploads((prev) =>
            prev.map((u) =>
              u.key === key ? { ...u, status: "done", attachment: data.attachment } : u,
            ),
          );
        }
      } catch {
        setUploads((prev) =>
          prev.map((u) => (u.key === key ? { ...u, status: "error", error: "нет связи" } : u)),
        );
      }
    }
  }

  function removeUpload(u: Upload) {
    setUploads((prev) => prev.filter((x) => x.key !== u.key));
    if (u.attachment) {
      fetch(`/api/attachments/${u.attachment.id}`, { method: "DELETE" }).catch(() => {});
    }
  }

  // ----- отправка -----

  function send() {
    if (!canSend) return;
    setError(null);
    const body = text.trim();
    startTransition(async () => {
      const res = await safe(addComment)(leadId, body, readyIds);
      if (res.ok && res.item) {
        setLocal((prev) => [res.item as FeedItem, ...prev]);
        setText("");
        setUploads([]);
        setEmojiOpen(false);
      } else {
        setError(res.error ?? "Не удалось добавить запись");
      }
    });
  }

  function insertEmoji(emoji: string) {
    const el = textRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    setText(next);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + emoji.length;
      el?.setSelectionRange(pos, pos);
    });
  }

  return (
    <Card className={cn("flex min-h-0 flex-col overflow-hidden", className)}>
      {/* Вкладки и инструменты */}
      <div className="flex items-center gap-2 px-4 pt-3">
        <span className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
          Лог примечания
        </span>
        <div className="ml-auto flex items-center gap-1 text-muted-foreground">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((o) => !o);
              setQuery("");
            }}
            className={cn(
              "rounded-md p-1.5 hover:bg-accent hover:text-accent-foreground",
              searchOpen && "bg-accent text-accent-foreground",
            )}
            title="Поиск по истории"
            aria-label="Поиск по истории"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setOnlyFiles((v) => !v)}
            className={cn(
              "flex items-center gap-0.5 rounded-md p-1.5 text-xs hover:bg-accent hover:text-accent-foreground",
              onlyFiles && "bg-accent text-accent-foreground",
            )}
            title={onlyFiles ? "Показать всё" : "Только записи с файлами"}
            aria-label="Файлы"
          >
            <Paperclip className="h-4 w-4" />
            <sup className="text-[10px]">{attachmentsCount}</sup>
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="relative px-4 pt-3">
          <Search className="pointer-events-none absolute left-6 top-1/2 mt-1.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                setSearchOpen(false);
              }
            }}
            placeholder="Поиск по истории…"
            aria-label="Поиск по истории"
            className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>
      )}

      {/* Поле ввода */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="px-4 pb-3 pt-4"
      >
        <div className="flex gap-3">
          <AuthorAvatar author={{ id: currentUser.id, name: currentUser.name }} />
          <div className="min-w-0 flex-1">
            <div
              className="rounded-lg border border-input bg-muted/30 focus-within:ring-1 focus-within:ring-ring"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
              }}
            >
              <textarea
                ref={textRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                onPaste={(e) => {
                  if (e.clipboardData.files.length) {
                    e.preventDefault();
                    uploadFiles(e.clipboardData.files);
                  }
                }}
                rows={expanded ? 8 : 2}
                maxLength={5000}
                placeholder="Запишите внутреннюю записку…"
                aria-label="Новая запись"
                disabled={pending}
                className="block w-full resize-none bg-transparent px-3 pt-2.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none disabled:opacity-60"
              />

              {uploads.length > 0 && (
                <div className="flex flex-wrap gap-1.5 px-3 pb-1 pt-1.5">
                  {uploads.map((u) => (
                    <span
                      key={u.key}
                      className={cn(
                        "inline-flex max-w-full items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-xs",
                        u.status === "error" && "border-destructive/50 text-destructive",
                      )}
                    >
                      {u.status === "uploading" ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                      ) : (
                        <FileText className="h-3 w-3 shrink-0" />
                      )}
                      <span className="max-w-[12rem] truncate">{u.name}</span>
                      <span className="text-muted-foreground">
                        {u.status === "error" ? u.error : formatSize(u.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeUpload(u)}
                        className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                        aria-label={`Убрать файл ${u.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="relative mx-3 flex items-center gap-1 border-t py-1.5 text-muted-foreground">
                <button
                  type="button"
                  onClick={() => setEmojiOpen((o) => !o)}
                  className="rounded p-1 hover:bg-accent hover:text-accent-foreground"
                  title="Смайлик"
                  aria-label="Смайлик"
                >
                  <Smile className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="rounded p-1 hover:bg-accent hover:text-accent-foreground"
                  title="Прикрепить файл (до 10 МБ)"
                  aria-label="Прикрепить файл"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files?.length) uploadFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="ml-auto rounded p-1 hover:bg-accent hover:text-accent-foreground"
                  title={expanded ? "Свернуть поле" : "Развернуть поле"}
                  aria-label={expanded ? "Свернуть поле" : "Развернуть поле"}
                >
                  {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>

                {emojiOpen && (
                  <div className="absolute left-0 top-full z-20 mt-1 grid grid-cols-8 gap-0.5 rounded-md border bg-popover p-1.5 shadow-lg">
                    {EMOJI.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => insertEmoji(em)}
                        className="rounded p-1 text-lg leading-none hover:bg-accent"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-2 flex items-center gap-3">
              <Button type="submit" size="sm" disabled={!canSend}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                Лог
              </Button>
              {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
          </div>
        </div>
      </form>

      {/* Лента */}
      <div className="min-h-[200px] flex-1 overflow-y-auto px-4 pb-4">
        {items.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            История пуста. Запишите итог звонка или договорённости.
          </p>
        )}
        {items.length > 0 && visible.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">Ничего не найдено</p>
        )}

        {groups.map((g) => (
          <section key={g.day}>
            <div className="my-3 flex items-center gap-3 text-xs font-semibold text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              {g.day}
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className="space-y-4">
              {g.items.map((it) => (
                <FeedEntry
                  key={it.id}
                  item={it}
                  now={now}
                  canDelete={isAdmin || (it.author.id !== null && it.author.id === currentUser.id)}
                  onDelete={removeItem}
                />
              ))}
            </div>
          </section>
        ))}

        {hasMore && (
          <div className="mt-4 flex flex-col items-center gap-1">
            {(query.trim() !== "" || onlyFiles) && (
              <p className="text-xs text-muted-foreground">
                Поиск идёт по загруженным записям — загрузите более старые.
              </p>
            )}
            <Button type="button" variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
              {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
              Показать ещё
            </Button>
            {moreError && <p className="text-xs text-destructive">{moreError}</p>}
          </div>
        )}
      </div>
    </Card>
  );
}

function FeedEntry({
  item,
  now,
  canDelete,
  onDelete,
}: {
  item: FeedItem;
  now: number;
  canDelete: boolean;
  onDelete: (item: FeedItem) => Promise<string | null>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function confirmDelete() {
    setBusy(true);
    setErr(null);
    const e = await onDelete(item);
    setBusy(false);
    if (e) setErr(e);
  }

  const hasFiles = item.kind === "note" && item.attachments.length > 0;

  return (
    <article className="group relative flex gap-3" data-kind={item.kind} data-feed-id={item.id}>
      <AuthorAvatar author={item.author} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1 pr-7 text-sm">
          <span className="font-semibold">{item.author.name}</span>
          <span
            className="text-xs text-muted-foreground"
            title={formatDate(item.createdAt)}
            suppressHydrationWarning
          >
            - {timeAgo(item.createdAt, now)}
          </span>
        </div>
        {canDelete && !confirming && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="absolute right-0 top-0 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-60"
            title="Удалить запись"
            aria-label="Удалить запись"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
        {confirming && (
          <div className="my-1 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs">
            <span>
              {hasFiles ? "Удалить запись вместе с файлами?" : "Удалить запись?"}
            </span>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                setErr(null);
              }}
              className="rounded px-2 py-0.5 hover:bg-background"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={confirmDelete}
              className="inline-flex items-center gap-1 rounded bg-destructive px-2 py-0.5 font-medium text-destructive-foreground disabled:opacity-60"
            >
              {busy && <Loader2 className="h-3 w-3 animate-spin" />}
              Удалить
            </button>
            {err && <span className="text-destructive">{err}</span>}
          </div>
        )}

        {item.kind === "note" ? (
          <>
            {item.text && (
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{item.text}</p>
            )}
            {item.attachments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {item.attachments.map((a) => (
                  <AttachmentTile key={a.id} a={a} />
                ))}
              </div>
            )}
          </>
        ) : (
          <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-sm marker:text-muted-foreground">
            {item.text && <li className="break-words">{item.text}</li>}
            {item.changes.map((c, i) => (
              <li key={i} className="break-words">
                <span>{c.from ?? "—"}</span>
                <ArrowRight className="mx-1.5 inline h-3.5 w-3.5 align-[-2px] text-muted-foreground" />
                <span className="font-semibold text-foreground underline decoration-foreground/30 underline-offset-2">{c.to ?? "—"}</span>{" "}
                <span className="italic text-muted-foreground">({c.field})</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function AttachmentTile({ a }: { a: AttachmentDTO }) {
  const url = `/api/attachments/${a.id}`;
  if (isImage(a)) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={`${a.fileName} · ${formatSize(a.size)}`}
        className="block overflow-hidden rounded-md border bg-muted"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={a.fileName} loading="lazy" className="h-28 max-w-[14rem] object-cover" />
      </a>
    );
  }
  return (
    <div className="flex max-w-full items-center gap-2 rounded-md border bg-muted/40 py-1.5 pl-2 pr-1 text-sm">
      <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="min-w-0 hover:underline"
        title={a.fileName}
      >
        <div className="max-w-[14rem] truncate font-medium">{a.fileName}</div>
        <div className="text-xs text-muted-foreground">{formatSize(a.size)}</div>
      </a>
      <a
        href={`${url}?download=1`}
        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        title="Скачать"
        aria-label={`Скачать ${a.fileName}`}
      >
        <Download className="h-4 w-4" />
      </a>
    </div>
  );
}
