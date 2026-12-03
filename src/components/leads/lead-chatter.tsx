"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, MessageSquare, Send } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn, formatDate } from "@/lib/utils";
import { addComment } from "@/actions/leads";
import type { CommentDTO } from "@/lib/types";

function initials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Чаттер лида: история комментариев и поле нового сообщения. */
export function LeadChatter({
  leadId,
  initialComments,
  currentUserId,
  className,
}: {
  leadId: string;
  initialComments: CommentDTO[];
  currentUserId: string;
  className?: string;
}) {
  const [comments, setComments] = useState(initialComments);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);

  // Прокрутка к последнему сообщению (при открытии и после отправки).
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [comments.length]);

  function send() {
    const body = text.trim();
    if (!body || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await addComment(leadId, body);
      if (res.ok && res.comment) {
        setComments((prev) => [...prev, res.comment as CommentDTO]);
        setText("");
      } else {
        setError(res.error ?? "Не удалось добавить комментарий");
      }
    });
  }

  return (
    <Card className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <MessageSquare className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Чаттер</h2>
        <span className="text-xs text-muted-foreground">{comments.length}</span>
      </div>

      <div ref={listRef} className="min-h-[200px] flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {comments.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Пока нет комментариев. Запишите итог звонка или договорённости.
          </p>
        )}
        {comments.map((c) => {
          const mine = c.author.id === currentUserId;
          return (
            <div key={c.id} className={cn("flex gap-2", mine && "flex-row-reverse")}>
              <Avatar className="h-7 w-7 shrink-0">
                <AvatarFallback className="text-[10px]">{initials(c.author.name)}</AvatarFallback>
              </Avatar>
              <div
                className={cn(
                  "max-w-[85%] rounded-lg px-3 py-2",
                  mine ? "bg-primary/10" : "bg-muted/70",
                )}
              >
                <div className="mb-0.5 flex items-baseline justify-between gap-3">
                  <span className="text-xs font-medium">{c.author.name}</span>
                  <span className="text-[10px] text-muted-foreground">{formatDate(c.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm">{c.text}</p>
              </div>
            </div>
          );
        })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="border-t p-3"
      >
        <div className="flex items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={2}
            maxLength={5000}
            placeholder="Комментарий… (Enter — отправить, Shift+Enter — новая строка)"
            aria-label="Новый комментарий"
            disabled={pending}
            className="max-h-40 min-h-[2.5rem] flex-1 resize-y rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
          />
          <Button type="submit" size="icon" disabled={pending || !text.trim()} aria-label="Отправить">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      </form>
    </Card>
  );
}
