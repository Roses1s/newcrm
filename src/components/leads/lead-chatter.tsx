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
  Pencil,
  RefreshCw,
  Search,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { APP_TIME_ZONE, cn, formatDate } from "@/lib/utils";
import { UserAvatar } from "@/components/user-avatar";
import { MAX_ATTACHMENTS_PER_NOTE, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { addComment, deleteFeedItem, editComment, loadMoreFeed, type CommentFilesEdit } from "@/actions/leads";
import { compareFeedItems } from "@/lib/feed-order";
import type { AttachmentDTO, FeedAuthor, FeedItem } from "@/lib/types";
import { safe } from "@/lib/safe-action";
import { ImageViewer, type ViewerImage } from "@/components/image-viewer";

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

/** Аватар автора записи; системные записи без автора — серым. */
function AuthorAvatar({ author, className }: { author: FeedAuthor; className?: string }) {
  return <UserAvatar name={author.name} size="lg" muted={!author.id} className={className} />;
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

/** Заголовок дня: «7 сентября 2026 г.» (по времени CRM). */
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

function isPdf(a: AttachmentDTO): boolean {
  return a.mimeType === "application/pdf";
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

/** Загрузка одного файла в чаттер (ещё не отправленный — до «Отправить» / «Сохранить»). */
type UploadFn = (file: File) => Promise<{ attachment?: AttachmentDTO; error?: string }>;

async function uploadAttachment(leadId: string, orderId: string | null, file: File) {
  if (file.size > MAX_UPLOAD_BYTES) return { error: "больше 10 МБ" };
  try {
    const fd = new FormData();
    fd.append("file", file);
    if (orderId) fd.append("orderId", orderId);
    const res = await fetch(`/api/leads/${leadId}/attachments`, { method: "POST", body: fd });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return { error: res.status === 413 ? "больше 10 МБ" : data?.error ?? "ошибка загрузки" };
    return { attachment: data.attachment as AttachmentDTO };
  } catch {
    return { error: "нет связи" };
  }
}

/** Файл в правке сообщения (0.19.16). */
type EditSlot = { key: string; existing?: AttachmentDTO; upload?: Upload };

/** Убрать загруженный, но не отправленный файл (с сервера тоже). */
function dropPending(a: AttachmentDTO | undefined) {
  if (a) fetch(`/api/attachments/${a.id}`, { method: "DELETE" }).catch(() => {});
}

const uploadKey = () => `${Date.now()}-${Math.random()}`;

// ---------------------------------------------------------------------------
// Чаттер
// ---------------------------------------------------------------------------

/**
 * Чаттер лида в стиле Odoo: «Лог примечания», история изменений, файлы.
 * С orderId — чаттер заявки этого лида (0.13): свои записи и файлы.
 */
export function LeadChatter({
  leadId,
  orderId = null,
  initialItems,
  initialHasMore = false,
  currentUser,
  className,
  readOnly = false,
}: {
  leadId: string;
  /** Чаттер заявки (null — чаттер лида). */
  orderId?: string | null;
  initialItems: FeedItem[];
  /** Есть ли записи старше загруженных (кнопка «Показать ещё»). */
  initialHasMore?: boolean;
  /** isAdmin — может править любые сообщения (0.19.15); свои — любой автор. */
  currentUser: { id: string; name: string; isAdmin?: boolean };
  className?: string;
  /** Только чтение (лид в отказе, 0.19.1): без поля ввода и удаления. */
  readOnly?: boolean;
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
  // Изменённые в этой вкладке сообщения (0.19.15): новая версия записи.
  const [edited, setEdited] = useState<Record<string, FeedItem>>({});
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
      all.push(edited[it.id] ?? it);
    }
    return all.sort(compareFeedItems);
  }, [local, initialItems, older, removed, edited]);

  // Есть ли ещё не загруженные записи (после подгрузки — по ответу сервера).
  const hasMore = olderHasMore ?? initialHasMore;

  async function loadMore() {
    // Курсор — самая старая из загруженных с сервера записей.
    const loaded = [...initialItems, ...older].sort(compareFeedItems);
    const oldest = loaded[loaded.length - 1];
    if (!oldest || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    const res = await safe(loadMoreFeed)(leadId, { createdAt: oldest.createdAt, id: oldest.id }, orderId);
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
    const res = await safe(deleteFeedItem)(leadId, item.kind, item.id, orderId);
    if (!res.ok) return res.error ?? "Не удалось удалить запись";
    setRemoved((prev) => new Set(prev).add(item.id));
    return null;
  }

  const uploadOne: UploadFn = (file) => uploadAttachment(leadId, orderId, file);

  async function saveEdit(item: FeedItem, newText: string, files: CommentFilesEdit): Promise<string | null> {
    const res = await safe(editComment)(leadId, item.id, newText, orderId, files);
    if (!res.ok || !res.item) return res.error ?? "Не удалось сохранить";
    const saved = res.item;
    setEdited((prev) => ({ ...prev, [saved.id]: saved }));
    return null;
  }

  // Править можно только сообщения (не события): своё — автору, любое — Admin.
  const canEdit = (it: FeedItem) =>
    !readOnly && it.kind === "note" && (currentUser.isAdmin === true || it.author.id === currentUser.id);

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

  // Картинки и PDF ленты в порядке показа — для просмотра со стрелками ← →.
  const images = useMemo<ViewerImage[]>(
    () =>
      visible.flatMap((it) =>
        it.kind === "note"
          ? it.attachments
              .filter((a) => isImage(a) || isPdf(a))
              .map((a) => ({
                id: a.id,
                url: `/api/attachments/${a.id}`,
                fileName: a.fileName,
                kind: isPdf(a) ? ("pdf" as const) : ("image" as const),
              }))
          : [],
      ),
    [visible],
  );
  const [viewing, setViewing] = useState<string | null>(null);
  const viewIndex = viewing ? images.findIndex((im) => im.id === viewing) : -1;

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
      const key = uploadKey();
      setUploads((prev) => [...prev, { key, name: file.name, size: file.size, status: "uploading" }]);
      const r = await uploadOne(file);
      setUploads((prev) =>
        prev.map((u) =>
          u.key === key
            ? r.attachment
              ? { ...u, status: "done", attachment: r.attachment }
              : { ...u, status: "error", error: r.error }
            : u,
        ),
      );
    }
  }

  function removeUpload(u: Upload) {
    setUploads((prev) => prev.filter((x) => x.key !== u.key));
    dropPending(u.attachment);
  }

  // ----- отправка -----

  function send() {
    if (!canSend) return;
    setError(null);
    const body = text.trim();
    startTransition(async () => {
      const res = await safe(addComment)(leadId, body, readyIds, orderId);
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
      <div className="lead-chatter-head flex items-center gap-2 border-b px-4 py-3">
        <span
          role="tab"
          aria-selected="true"
          data-chatter-tab
          className="inline-flex h-8 items-center rounded-lg bg-grad px-3.5 text-[0.8125rem] font-semibold text-white shadow-accent"
        >
          Лог примечания
        </span>
        <div className="ml-auto flex items-center gap-1 text-ink-3">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((o) => !o);
              setQuery("");
            }}
            className={cn(
              "grid h-8 w-8 place-items-center rounded-lg transition-colors hover:bg-secondary hover:text-primary",
              searchOpen && "bg-primary-soft text-primary-ink",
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
              "relative grid h-8 w-8 place-items-center rounded-lg transition-colors hover:bg-secondary hover:text-primary",
              onlyFiles && "bg-primary-soft text-primary-ink",
            )}
            title={onlyFiles ? "Показать всё" : "Только записи с файлами"}
            aria-label={`Файлы: ${attachmentsCount}`}
            data-files-count={attachmentsCount}
          >
            <Paperclip className="h-4 w-4" />
            {attachmentsCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.5625rem] font-bold leading-none text-primary-foreground">
                {attachmentsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="relative px-4 pt-3">
          <Search className="pointer-events-none absolute left-7 top-1/2 mt-1.5 h-4 w-4 -translate-y-1/2 text-ink-3" />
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
            className="h-10 w-full rounded-full border bg-card pl-10 pr-3 text-[0.8125rem] focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[0.1875rem] focus-visible:ring-primary/15"
          />
        </div>
      )}

      {/* Поле ввода (у лида в отказе — нет: только чтение, 0.19.1) */}
      {!readOnly && (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="border-b px-4 pb-4 pt-4"
      >
        <div className="flex gap-3">
          <AuthorAvatar author={{ id: currentUser.id, name: currentUser.name }} />
          <div className="min-w-0 flex-1">
            <div
              className="rounded-[0.875rem] border bg-surface-2 transition-[border-color,box-shadow] focus-within:border-primary focus-within:bg-card focus-within:ring-[0.1875rem] focus-within:ring-primary/15"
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
                placeholder="Запишите внутреннюю запись…"
                aria-label="Новая запись"
                disabled={pending}
                className="block w-full resize-none bg-transparent px-3.5 pt-3 text-[0.84375rem] placeholder:text-ink-3 focus-visible:outline-none disabled:opacity-60"
              />

              {uploads.length > 0 && (
                <div className="flex flex-wrap gap-1.5 px-3 pb-1 pt-1.5">
                  {uploads.map((u) => (
                    <span
                      key={u.key}
                      className={cn(
                        "inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs",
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

              <div className="relative mx-3 flex items-center gap-1 border-t py-1.5 text-ink-3">
                <button
                  type="button"
                  onClick={() => setEmojiOpen((o) => !o)}
                  className="rounded-lg p-1 transition-colors hover:bg-secondary hover:text-primary"
                  title="Смайлик"
                  aria-label="Смайлик"
                >
                  <Smile className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="rounded-lg p-1 transition-colors hover:bg-secondary hover:text-primary"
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
                  className="rounded-lg p-1 transition-colors hover:bg-secondary hover:text-primary"
                  title={expanded ? "Свернуть поле" : "Развернуть поле"}
                  aria-label={expanded ? "Свернуть поле" : "Развернуть поле"}
                >
                  {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
                <Button type="submit" size="sm" disabled={!canSend} className="ml-auto h-8 rounded-lg px-4" data-chatter-send>
                  {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Лог
                </Button>

                {emojiOpen && (
                  <div className="absolute left-0 top-full z-20 mt-1 grid grid-cols-8 gap-0.5 rounded-xl border bg-popover p-1.5 shadow-lg">
                    {EMOJI.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => insertEmoji(em)}
                        className="rounded-lg p-1 text-lg leading-none hover:bg-secondary"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
          </div>
        </div>
      </form>
      )}

      {/* Лента */}
      <div className="lead-chatter-feed min-h-[12.5rem] flex-1 overflow-y-auto px-4 pb-4">
        {items.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {orderId
              ? "Записей пока нет. Добавьте примечание или прикрепите файлы — договор, ТТН."
              : "История пуста. Запишите итог звонка или договорённости."}
          </p>
        )}
        {items.length > 0 && visible.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">Ничего не найдено</p>
        )}

        {groups.map((g) => (
          <section key={g.day}>
            <div className="my-4 flex items-center gap-3 text-[0.71875rem] font-semibold text-ink-3">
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
                  onDelete={readOnly ? null : removeItem}
                  onEdit={canEdit(it) ? saveEdit : null}
                  onUpload={uploadOne}
                  onOpenImage={setViewing}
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

      {viewIndex >= 0 && (
        <ImageViewer
          images={images}
          index={viewIndex}
          onIndex={(i) => setViewing(images[i]?.id ?? null)}
          onClose={() => setViewing(null)}
        />
      )}
    </Card>
  );
}

function FeedEntry({
  item,
  now,
  onDelete,
  onEdit,
  onUpload,
  onOpenImage,
}: {
  item: FeedItem;
  now: number;
  /** null — только чтение (без кнопки удаления). */
  onDelete: ((item: FeedItem) => Promise<string | null>) | null;
  /** Правка текста сообщения (0.19.15); null — без кнопки «Изменить». */
  onEdit: ((item: FeedItem, text: string, files: CommentFilesEdit) => Promise<string | null>) | null;
  /** Загрузка файла для правки (0.19.16). */
  onUpload: UploadFn;
  onOpenImage: (id: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  // Файлы в правке (0.19.16), по порядку: existing без upload — без изменений,
  // existing + upload — замена на месте, только upload — новый файл.
  const [slots, setSlots] = useState<EditSlot[]>([]);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const addFileRef = useRef<HTMLInputElement>(null);
  const replaceFileRef = useRef<HTMLInputElement>(null);
  const replaceKey = useRef<string | null>(null);

  // Поле правки: фокус в конец текста, высота — по тексту.
  useEffect(() => {
    const el = editRef.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);
  useEffect(() => {
    const el = editRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [draft, editing]);

  function startEdit() {
    if (item.kind !== "note") return;
    setDraft(item.text);
    setSlots(item.attachments.map((a) => ({ key: a.id, existing: a })));
    setRemovedIds([]);
    setEditErr(null);
    setConfirming(false);
    setEditing(true);
  }

  function cancelEdit() {
    // Загруженные в правке файлы не нужны — убрать с сервера.
    for (const sl of slots) dropPending(sl.upload?.attachment);
    setSlots([]);
    setRemovedIds([]);
    setEditing(false);
  }

  const setSlotUpload = (key: string, upload: Upload) =>
    setSlots((prev) => prev.map((sl) => (sl.key === key ? { ...sl, upload } : sl)));

  async function uploadInto(key: string, file: File) {
    setSlotUpload(key, { key: uploadKey(), name: file.name, size: file.size, status: "uploading" });
    const r = await onUpload(file);
    setSlotUpload(
      key,
      r.attachment
        ? { key: uploadKey(), name: file.name, size: file.size, status: "done", attachment: r.attachment }
        : { key: uploadKey(), name: file.name, size: file.size, status: "error", error: r.error },
    );
  }

  function addFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    if (slots.length + list.length > MAX_ATTACHMENTS_PER_NOTE) {
      setEditErr(`Не больше ${MAX_ATTACHMENTS_PER_NOTE} файлов в одной записи`);
      return;
    }
    setEditErr(null);
    const fresh = list.map((file) => ({ key: uploadKey(), file }));
    setSlots((prev) => [...prev, ...fresh.map(({ key }) => ({ key }))]);
    for (const { key, file } of fresh) void uploadInto(key, file);
  }

  function replaceFile(key: string, file: File) {
    const sl = slots.find((x) => x.key === key);
    if (!sl) return;
    dropPending(sl.upload?.attachment);
    setEditErr(null);
    void uploadInto(key, file);
  }

  function removeSlot(key: string) {
    const sl = slots.find((x) => x.key === key);
    if (!sl) return;
    dropPending(sl.upload?.attachment);
    if (sl.existing) setRemovedIds((prev) => [...prev, sl.existing!.id]);
    setSlots((prev) => prev.filter((x) => x.key !== key));
    setEditErr(null);
  }

  /** Отменить замену — вернуть прежний файл. */
  function undoReplace(key: string) {
    const sl = slots.find((x) => x.key === key);
    dropPending(sl?.upload?.attachment);
    setSlots((prev) => prev.map((x) => (x.key === key ? { key: x.key, existing: x.existing } : x)));
  }

  const editUploading = slots.some((sl) => sl.upload?.status === "uploading");

  async function saveEdit() {
    if (!onEdit || saving || editUploading) return;
    const files: CommentFilesEdit = {
      remove: removedIds,
      // Неудачная загрузка замены — замены нет (остаётся прежний файл).
      replace: slots
        .filter((sl) => sl.existing && sl.upload?.status === "done")
        .map((sl) => ({ from: sl.existing!.id, to: sl.upload!.attachment!.id })),
      add: slots.filter((sl) => !sl.existing && sl.upload?.status === "done").map((sl) => sl.upload!.attachment!.id),
    };
    setSaving(true);
    setEditErr(null);
    const e = await onEdit(item, draft, files);
    setSaving(false);
    if (e) {
      setEditErr(e);
      return;
    }
    // Неудачные загрузки новых файлов — просто убрать из правки.
    setSlots([]);
    setRemovedIds([]);
    setEditing(false);
  }

  async function confirmDelete() {
    setBusy(true);
    setErr(null);
    if (!onDelete) return;
    const e = await onDelete(item);
    setBusy(false);
    if (e) setErr(e);
  }

  const hasFiles = item.kind === "note" && item.attachments.length > 0;

  return (
    <article className="group relative flex gap-3" data-kind={item.kind} data-feed-id={item.id}>
      <AuthorAvatar author={item.author} />
      <div className="min-w-0 flex-1">
        <div className={cn("flex flex-wrap items-baseline gap-x-1 text-sm", onEdit ? "pr-14" : "pr-7")}>
          <span className="text-[0.8125rem] font-semibold">{item.author.name}</span>
          <span
            className="text-xs text-muted-foreground"
            title={formatDate(item.createdAt)}
            suppressHydrationWarning
          >
            - {timeAgo(item.createdAt, now)}
          </span>
          {item.kind === "note" && item.editedAt && (
            <span
              className="text-xs text-muted-foreground"
              title={`Изменено ${formatDate(item.editedAt)}`}
              data-edited
              suppressHydrationWarning
            >
              (изменено)
            </span>
          )}
        </div>
        {/* Изменить (0.19.15) — своё сообщение автору, любое — Admin. */}
        {!confirming && !editing && onEdit && (
          <button
            type="button"
            onClick={startEdit}
            className="absolute right-7 top-0 rounded-lg p-1 text-ink-3 opacity-0 transition-opacity hover:bg-surface-hover hover:text-primary focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-60"
            title="Изменить сообщение"
            aria-label="Изменить сообщение"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
        {/* Удалить можно любую запись (у кого есть доступ к лиду). */}
        {!confirming && !editing && onDelete && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="absolute right-0 top-0 rounded-lg p-1 text-ink-3 opacity-0 transition-opacity hover:bg-destructive-soft hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-60"
            title="Удалить запись"
            aria-label="Удалить запись"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
        {confirming && (
          <div className="my-1 flex flex-wrap items-center gap-2 rounded-xl bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive">
            <span>
              {hasFiles ? "Удалить запись вместе с файлами?" : "Удалить запись?"}
            </span>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                setErr(null);
              }}
              className="rounded-full px-2.5 py-0.5 text-foreground hover:bg-card"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={confirmDelete}
              className="inline-flex items-center gap-1 rounded-full bg-destructive px-2.5 py-0.5 font-semibold text-destructive-foreground disabled:opacity-60"
            >
              {busy && <Loader2 className="h-3 w-3 animate-spin" />}
              Удалить
            </button>
            {err && <span className="text-destructive">{err}</span>}
          </div>
        )}

        {item.kind === "note" ? (
          <>
            {editing ? (
              <div
                className="mt-1"
                data-feed-edit
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  if (e.dataTransfer.files.length) {
                    e.preventDefault();
                    addFiles(e.dataTransfer.files);
                  }
                }}
              >
                <textarea
                  ref={editRef}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setEditErr(null);
                  }}
                  onKeyDown={(e) => {
                    // Как при отправке: Enter — сохранить, Shift+Enter — новая строка; Esc — отмена.
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      saveEdit();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      cancelEdit();
                    }
                  }}
                  onPaste={(e) => {
                    if (e.clipboardData.files.length) {
                      e.preventDefault();
                      addFiles(e.clipboardData.files);
                    }
                  }}
                  rows={2}
                  maxLength={5000}
                  disabled={saving}
                  aria-label="Текст сообщения"
                  className={cn(
                    "block w-full resize-none rounded-xl border bg-card px-3 py-2 text-[0.84375rem] focus:border-primary focus:shadow-[0_0_0_0.1875rem_hsl(var(--primary)/0.15)] focus:outline-none",
                    editErr && "border-destructive/60",
                  )}
                />
                {/* Файлы сообщения (0.19.16): заменить на месте, убрать, прикрепить новые. */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-edit-files>
                  {slots.map((sl) => {
                    const up = sl.upload;
                    const name = up?.name ?? sl.existing?.fileName ?? "";
                    return (
                      <span
                        key={sl.key}
                        data-edit-file={sl.existing?.id ?? "new"}
                        title={sl.existing && up ? `Заменяет «${sl.existing.fileName}»` : undefined}
                        className={cn(
                          "inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs",
                          up?.status === "error" && "border-destructive/50 text-destructive",
                          sl.existing && up?.status === "done" && "border-primary/50",
                        )}
                      >
                        {up?.status === "uploading" ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                        ) : (
                          <FileText className="h-3 w-3 shrink-0" />
                        )}
                        <span className="max-w-[12rem] truncate">{name}</span>
                        <span className="text-muted-foreground">
                          {up?.status === "error"
                            ? up.error
                            : formatSize(up?.size ?? sl.existing?.size ?? 0)}
                          {sl.existing && up && up.status !== "error" && " · замена"}
                        </span>
                        {sl.existing && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              replaceKey.current = sl.key;
                              replaceFileRef.current?.click();
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:text-primary"
                            title="Заменить файл"
                            aria-label={`Заменить файл ${sl.existing.fileName}`}
                          >
                            <RefreshCw className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => (sl.existing && up ? undoReplace(sl.key) : removeSlot(sl.key))}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                          title={sl.existing && up ? "Отменить замену" : "Убрать файл из сообщения"}
                          aria-label={sl.existing && up ? `Отменить замену ${sl.existing.fileName}` : `Убрать файл ${name}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                  <button
                    type="button"
                    disabled={saving || slots.length >= MAX_ATTACHMENTS_PER_NOTE}
                    onClick={() => addFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-xs text-ink-3 hover:border-primary hover:text-primary disabled:opacity-50"
                    title={`Не больше ${MAX_ATTACHMENTS_PER_NOTE} файлов, до 10 МБ каждый`}
                  >
                    <Paperclip className="h-3 w-3" />
                    Прикрепить файл
                  </button>
                  <input
                    ref={addFileRef}
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => {
                      if (e.target.files) addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <input
                    ref={replaceFileRef}
                    type="file"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file && replaceKey.current) replaceFile(replaceKey.current, file);
                      e.target.value = "";
                    }}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={saveEdit}
                    disabled={saving || editUploading}
                    className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                    Сохранить
                  </button>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    disabled={saving}
                    className="rounded-full px-3 py-1 text-foreground hover:bg-surface-hover"
                  >
                    Отмена
                  </button>
                  <span className="text-muted-foreground max-md:hidden">Enter — сохранить, Esc — отмена</span>
                  {editErr && <span className="font-medium text-destructive">{editErr}</span>}
                </div>
              </div>
            ) : item.text && (
              <p className="mt-1 whitespace-pre-wrap break-words rounded-[0.25rem_0.875rem_0.875rem_0.875rem] bg-surface-2 px-3 py-2 text-[0.84375rem] ring-1 ring-border">{item.text}</p>
            )}
            {item.attachments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {item.attachments.map((a) => (
                  <AttachmentTile key={a.id} a={a} onOpen={onOpenImage} />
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
                <ArrowRight className="mx-1.5 inline h-3.5 w-3.5 align-[-0.125rem] text-muted-foreground" />
                <span className="font-semibold text-primary-ink">{c.to ?? "—"}</span>{" "}
                <span className="italic text-muted-foreground">({c.field})</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function AttachmentTile({ a, onOpen }: { a: AttachmentDTO; onOpen: (id: string) => void }) {
  const url = `/api/attachments/${a.id}`;
  if (isImage(a)) {
    // Картинка открывается в просмотрщике поверх страницы (0.14.1);
    // Ctrl/⌘/средняя кнопка — по-прежнему в новой вкладке.
    return (
      <a
        href={url}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen(a.id);
        }}
        title={`${a.fileName} · ${formatSize(a.size)}`}
        className="block cursor-zoom-in overflow-hidden rounded-xl border bg-secondary"
        data-image-tile
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={a.fileName} loading="lazy" className="h-28 max-w-[14rem] object-cover" />
      </a>
    );
  }
  return (
    <div className="flex max-w-full items-center gap-2 rounded-xl border bg-surface-2 py-1.5 pl-2 pr-1 text-[0.8125rem]">
      <FileText className="h-5 w-5 shrink-0 text-primary" />
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          // PDF — в просмотрщике поверх страницы, как картинки (0.15.3);
          // Ctrl/⌘/средняя кнопка — в новой вкладке.
          if (!isPdf(a) || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen(a.id);
        }}
        className={cn("min-w-0 hover:underline", isPdf(a) && "cursor-zoom-in")}
        title={a.fileName}
        data-pdf-tile={isPdf(a) || undefined}
      >
        <div className="max-w-[14rem] truncate font-medium">{a.fileName}</div>
        <div className="text-xs text-muted-foreground">{formatSize(a.size)}</div>
      </a>
      <a
        href={`${url}?download=1`}
        className="rounded-lg p-1 text-ink-3 hover:bg-secondary hover:text-primary"
        title="Скачать"
        aria-label={`Скачать ${a.fileName}`}
      >
        <Download className="h-4 w-4" />
      </a>
    </div>
  );
}
