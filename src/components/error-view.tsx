"use client";

import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Экран ошибки (сбой сервера, нет связи) — общий для error.tsx. */
export function ErrorView({ reset, digest }: { reset: () => void; digest?: string }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
        <AlertTriangle className="h-8 w-8" />
      </div>
      <div>
        <h1 className="text-xl font-bold tracking-[-0.02em]">Что-то пошло не так</h1>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Не удалось загрузить страницу. Возможно, пропала связь или сервер обновляется —
          подождите минуту и попробуйте ещё раз.
        </p>
        {digest && (
          <p className="mt-2 text-xs text-muted-foreground">Код ошибки: {digest}</p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={reset}>
          <RotateCcw className="h-4 w-4" />
          Повторить
        </Button>
        <Button variant="outline" asChild>
          <Link href="/leads">На главную</Link>
        </Button>
      </div>
    </div>
  );
}
