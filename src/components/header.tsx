"use client";

import { Suspense, useCallback, useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { MobileNav } from "@/components/sidebar";
import { HeaderBoardSearch } from "@/components/board-search";
import type { SessionUser, SidebarPlan } from "@/lib/types";

// Верхняя панель: кнопка меню (телефон) слева, поиск по центру (с 0.14 — на
// всех страницах: «Лиды», «Заявки», «Клиенты», «Звонки», «Аналитика» фильтруются им, на остальных
// Enter ведёт на доску), переключатель темы справа. Строки раздела
// («Продажи › Лиды») нет — убрана в 0.12.3.
// Профиль и выход — внизу бокового меню.
export function Header({ user, dueCalls = 0, plan = null }: { user: SessionUser; dueCalls?: number; plan?: SidebarPlan | null }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <header className="sticky top-0 z-30 h-16 border-b bg-background/85 backdrop-blur-md">
      <div className="flex h-full w-full items-center gap-2 px-3 md:px-6">
        {/* Слева: меню (телефон) */}
        <div className="flex min-w-0 items-center gap-2 md:flex-1">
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

        {/* По центру: поиск */}
        <Suspense fallback={<div className="h-10 w-full max-w-md" />}>
          <HeaderBoardSearch className="min-w-0 flex-1 md:w-full md:max-w-md md:flex-none" />
        </Suspense>

        <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2 md:flex-1">
          <ThemeToggle />
        </div>
      </div>

      <MobileNav user={user} open={menuOpen} onClose={closeMenu} dueCalls={dueCalls} plan={plan} />
    </header>
  );
}
