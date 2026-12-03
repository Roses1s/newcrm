"use client";

import { Suspense, useCallback, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, User as UserIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { MobileNav } from "@/components/sidebar";
import { BOARD_PATH, HeaderBoardSearch } from "@/components/board-search";
import { logout } from "@/actions/auth";
import { ROLE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/types";

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function Header({ user }: { user: SessionUser }) {
  const initials = getInitials(user.name);
  const roleLabel = ROLE_LABELS[user.role];

  const pathname = usePathname();
  const showSearch = pathname === BOARD_PATH;
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b-2 border-primary bg-card px-3 shadow-sm md:px-6">
      {/* Слева: меню (телефон) */}
      <div className={cn("flex min-w-0 items-center gap-2 md:flex-1", !showSearch && "flex-1")}>
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 md:hidden"
          onClick={() => setMenuOpen(true)}
          aria-label="Открыть меню"
        >
          <Menu className="h-5 w-5" />
        </Button>
        {!showSearch && (
          <div className="truncate text-sm font-medium text-muted-foreground md:hidden">
            Детроид
          </div>
        )}
      </div>

      {/* По центру: поиск по доске (только на странице «Лиды») */}
      {showSearch && (
        <Suspense fallback={<div className="h-9 w-full max-w-md" />}>
          <HeaderBoardSearch className="min-w-0 flex-1 md:w-full md:max-w-md md:flex-none" />
        </Suspense>
      )}

      <div
        className={cn(
          "flex shrink-0 items-center justify-end gap-1 sm:gap-2 md:flex-1",
          !showSearch && "flex-1",
        )}
      >
        <ThemeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="flex items-center gap-2 px-2 py-1.5"
            >
              <Avatar className="h-8 w-8">
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div className="hidden text-left sm:block">
                <div className="text-sm font-medium leading-tight">
                  {user.name}
                </div>
                <div className="text-xs text-muted-foreground">{roleLabel}</div>
              </div>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="truncate">
              {user.email}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/profile" className="cursor-pointer">
                <UserIcon className="mr-2 h-4 w-4" />
                Профиль
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() =>
                // Если сервер не ответил — всё равно выходим (сброс cookie).
                logout().catch(() => window.location.assign("/api/auth/logout"))
              }
            >
              <LogOut className="mr-2 h-4 w-4" />
              Выйти
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <MobileNav role={user.role} open={menuOpen} onClose={closeMenu} />
    </header>
  );
}
