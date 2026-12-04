"use client";

import { useState } from "react";
import { Logo } from "@/components/logo";
import { login } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safe } from "@/lib/safe-action";

export default function LoginPage() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const formData = new FormData(e.currentTarget);
    const res = await safe(login)(formData);
    // При успехе login выполняет redirect (навигация произойдёт автоматически).
    if (res?.error) {
      setError(res.error);
      setPending(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4">
      {/* Лавандовый фон в цветах макета */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_15%_10%,hsl(var(--primary)/0.22),transparent_70%),radial-gradient(50%_45%_at_90%_90%,hsl(var(--primary)/0.18),transparent_70%),radial-gradient(40%_35%_at_85%_15%,rgba(236,72,153,0.10),transparent_70%)]"
      />
      <div className="relative w-full max-w-[23.75rem]">
        <div className="rounded-[1.125rem] border bg-card/95 p-8 shadow-lg backdrop-blur">
          <div className="mb-6 flex flex-col items-center text-center">
            <Logo className="mb-3 h-20 w-20 text-foreground" />
            <h1 className="text-[1.375rem] font-bold tracking-[-0.025em]">Вход в CRM</h1>
            <p className="mt-1 text-[0.8125rem] text-ink-3">CRM Детроид</p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                placeholder="name@detroid.ru"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Пароль</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </div>
            {error && (
              <p className="rounded-xl bg-destructive-soft px-3 py-2 text-[0.8125rem] font-medium text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? "Вход…" : "Войти"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
