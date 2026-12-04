"use client";

import { Suspense, useCallback, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { MobileNav, sectionOf } from "@/components/sidebar";
import { BOARD_PATH, HeaderBoardSearch } from "@/components/board-search";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/types";

// Верхняя панель (как в макете): раздел слева, поиск по доске по центру
// (только на странице «Лиды»), переключатель темы справа.
// Профиль и выход — внизу бокового меню.
export function Header({ user }: { user: SessionUser }) {
  const pathname = usePathname();
  const showSearch = pathname === BOARD_PATH;
  const section = sectionOf(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur-md md:px-6">
      {/* Слева: меню (телефон) и раздел */}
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
        {section && (
          <div
            className={cn(
              "min-w-0 items-center gap-1.5 text-[0.78125rem]",
              showSearch ? "hidden lg:flex" : "flex",
            )}
          >
            <span className="hidden shrink-0 text-ink-3 sm:inline">{section.group}</span>
            <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-ink-4 sm:inline" />
            <span className="truncate font-semibold">{section.label}</span>
          </div>
        )}
      </div>

      {/* По центру: поиск по доске (только на странице «Лиды») */}
      {showSearch && (
        <Suspense fallback={<div className="h-10 w-full max-w-md" />}>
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
      </div>

      <MobileNav user={user} open={menuOpen} onClose={closeMenu} />
    </header>
  );
}
