"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronsUpDown, LogOut, Palette, User as UserIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/user-avatar";
import { logout } from "@/actions/auth";
import { ACCENTS, applyAccent, parseAccent, type Accent } from "@/lib/accent";
import { ROLE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/types";

/** Карточка сотрудника внизу бокового меню: профиль, акцент, выход. */
export function ProfileMenu({ user, collapsed = false }: { user: SessionUser; collapsed?: boolean }) {
  const roleLabel = ROLE_LABELS[user.role];
  const [accent, setAccent] = useState<Accent>("lavender");

  useEffect(() => {
    setAccent(parseAccent(document.documentElement.dataset.accent));
  }, []);

  function choose(next: Accent) {
    applyAccent(next);
    setAccent(next);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex w-full items-center gap-2.5 rounded-xl text-left transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-[0.1875rem] focus-visible:ring-ring/30 data-[state=open]:bg-secondary",
          collapsed ? "justify-center p-1.5" : "px-2 py-2",
        )}
        aria-label="Меню профиля"
        title={collapsed ? `${user.name} · ${roleLabel}` : undefined}
      >
        <UserAvatar name={user.name} src={user.avatarUrl} size="md" />
        {!collapsed && (
          <>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[0.8125rem] font-semibold leading-tight">{user.name}</span>
              <span className="truncate text-[0.71875rem] text-ink-3">{roleLabel}</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-ink-3" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        <DropdownMenuLabel className="truncate text-xs font-medium text-muted-foreground">
          {user.email}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile" className="cursor-pointer">
            <UserIcon className="h-4 w-4" />
            Профиль
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="flex items-center gap-2 text-[0.65625rem] font-semibold uppercase tracking-[0.07em] text-ink-3">
          <Palette className="h-3.5 w-3.5" />
          Акцент
        </DropdownMenuLabel>
        {ACCENTS.map((a) => (
          <DropdownMenuItem
            key={a.key}
            onSelect={(e) => {
              e.preventDefault();
              choose(a.key);
            }}
            aria-checked={accent === a.key}
            role="menuitemradio"
          >
            <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: a.swatch }} aria-hidden />
            {a.label}
            {accent === a.key && <Check className="ml-auto h-4 w-4 text-primary" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() =>
            // Если сервер не ответил — всё равно выходим (сброс cookie).
            logout().catch(() => window.location.assign("/api/auth/logout"))
          }
          className="text-destructive focus:bg-destructive-soft focus:text-destructive"
        >
          <LogOut className="h-4 w-4" />
          Выйти
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
