"use client";

import { Suspense, useCallback, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { MobileNav } from "@/components/sidebar";
import { BOARD_PATH, HeaderBoardSearch } from "@/components/board-search";
import { cn } from "@/lib/utils";
import type { SessionUser } from "@/lib/types";

// Верхняя панель: кнопка меню (телефон) слева, поиск по доске по центру
// (только на странице «Лиды»), переключатель темы справа. Строки раздела
// («Продажи › Лиды») нет — убрана в 0.12.3.
// Профиль и выход — внизу бокового меню.
export function Header({ user }: { user: SessionUser }) {
  const pathname = usePathname();
  const showSearch = pathname === BOARD_PATH;
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur-md md:px-6">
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
