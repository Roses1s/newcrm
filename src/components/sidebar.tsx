"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  ClipboardList,
  Users,
  BarChart3,
  Settings,
  UserCog,
  ChevronsLeft,
  ChevronsRight,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";
import { SIDEBAR_COOKIE } from "@/lib/constants";
import { ProfileMenu } from "@/components/profile-menu";
import type { Role, SessionUser } from "@/lib/types";

const APP_VERSION = "0.12.2";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutGrid;
  adminOnly?: boolean;
};

// Разделы меню — группами, как в макете.
const NAV: { label: string; items: NavItem[] }[] = [
  {
    label: "Продажи",
    items: [
      { href: "/leads", label: "Лиды", icon: LayoutGrid },
      { href: "/orders", label: "Заявки", icon: ClipboardList },
      { href: "/clients", label: "Клиенты", icon: Users },
    ],
  },
  {
    label: "Отчёты",
    items: [{ href: "/analytics", label: "Аналитика", icon: BarChart3 }],
  },
  {
    label: "Управление",
    items: [
      { href: "/users", label: "Пользователи", icon: UserCog, adminOnly: true },
      { href: "/settings", label: "Настройки", icon: Settings },
    ],
  },
];

/** Название раздела по адресу страницы (для шапки). */
export function sectionOf(pathname: string): { group: string; label: string } | null {
  for (const g of NAV) {
    for (const item of g.items) {
      if (pathname === item.href || pathname.startsWith(item.href + "/")) {
        return { group: g.label, label: item.label };
      }
    }
  }
  if (pathname.startsWith("/profile")) return { group: "Аккаунт", label: "Профиль" };
  return null;
}

function NavLinks({
  role,
  collapsed = false,
  onNavigate,
}: {
  role: Role;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav className="flex-1 overflow-y-auto">
      {NAV.map((group) => {
        const items = group.items.filter((item) => !item.adminOnly || role === "ADMIN");
        if (items.length === 0) return null;
        return (
          <div key={group.label} className="mb-2">
            {collapsed ? (
              <div className="mx-auto my-2.5 h-px w-6 bg-border" aria-hidden />
            ) : (
              <div className="px-3 pb-1.5 pt-3 text-[0.625rem] font-semibold uppercase tracking-[0.1em] text-ink-3">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + "/");
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    aria-label={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex h-10 items-center gap-3 rounded-[0.625rem] text-[0.8125rem] transition-colors",
                      collapsed ? "justify-center px-0" : "px-3",
                      active
                        ? "bg-primary-soft font-semibold text-primary-ink"
                        : "font-medium text-muted-foreground hover:bg-surface-hover hover:text-foreground",
                    )}
                  >
                    <Icon
                      className={cn("h-[1.125rem] w-[1.125rem] shrink-0", active ? "text-primary" : "text-ink-3 group-hover:text-foreground")}
                      strokeWidth={1.9}
                    />
                    {collapsed ? (
                      // Подсказка при наведении на иконку.
                      <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-md group-hover:block group-focus-visible:block">
                        {item.label}
                      </span>
                    ) : (
                      item.label
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      href="/leads"
      className={cn("flex items-center gap-3 pb-3 pt-1", collapsed ? "justify-center" : "px-2")}
      title={collapsed ? "CRM Детроид" : "На воронку лидов"}
    >
      <Logo className={cn("shrink-0 text-foreground", collapsed ? "h-10 w-10" : "h-11 w-11")} />
      {!collapsed && (
        <div className="min-w-0">
          <div className="truncate text-[0.90625rem] font-bold leading-tight tracking-[-0.01em]">CRM Детроид</div>
          <div className="truncate text-[0.71875rem] text-ink-3">Логистика</div>
        </div>
      )}
    </Link>
  );
}

/** Боковое меню на компьютере (сворачивается до иконок). */
export function Sidebar({
  user,
  initialCollapsed = false,
}: {
  user: SessionUser;
  initialCollapsed?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-card py-4 text-card-foreground transition-[width] duration-200 md:flex",
        collapsed ? "w-[4.5rem] px-2.5" : "w-[15.5rem] px-3",
      )}
      data-collapsed={collapsed ? "true" : "false"}
    >
      <Brand collapsed={collapsed} />
      <NavLinks role={user.role} collapsed={collapsed} />

      <div className="mt-2 space-y-1 border-t pt-3">
        <ProfileMenu user={user} collapsed={collapsed} />
        <div
          className={cn(
            "flex items-center pt-1 text-[0.6875rem] text-ink-3",
            collapsed ? "justify-center" : "justify-between pl-2",
          )}
        >
          {!collapsed && <span>Версия {APP_VERSION}</span>}
          <button
            type="button"
            onClick={toggle}
            className="grid h-8 w-8 place-items-center rounded-lg transition-colors hover:bg-secondary hover:text-primary"
            title={collapsed ? "Развернуть меню" : "Свернуть меню"}
            aria-label={collapsed ? "Развернуть меню" : "Свернуть меню"}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </aside>
  );
}

/** Выезжающее меню на телефоне (открывается кнопкой в шапке). */
export function MobileNav({
  user,
  open,
  onClose,
}: {
  user: SessionUser;
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();

  // Закрываем при переходе на другую страницу.
  useEffect(() => {
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Меню">
      <div className="absolute inset-0 bg-[rgba(23,15,60,0.38)] backdrop-blur-[2px]" onClick={onClose} />
      <aside className="absolute inset-y-0 left-0 flex w-[16.25rem] max-w-[85vw] flex-col border-r bg-card px-3 py-4 text-card-foreground shadow-lg">
        <div className="flex items-start justify-between">
          <Brand />
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-secondary hover:text-foreground"
            aria-label="Закрыть меню"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <NavLinks role={user.role} onNavigate={onClose} />
        <div className="mt-2 border-t pt-3">
          <ProfileMenu user={user} />
          <div className="px-2 pt-2 text-[0.6875rem] text-ink-3">Версия {APP_VERSION}</div>
        </div>
      </aside>
    </div>
  );
}
