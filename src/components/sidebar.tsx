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
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";
import { SIDEBAR_COOKIE } from "@/lib/constants";
import type { Role } from "@/lib/types";

const APP_VERSION = "0.10.1";


const NAV: {
  href: string;
  label: string;
  icon: typeof LayoutGrid;
  adminOnly?: boolean;
}[] = [
  { href: "/leads", label: "Лиды", icon: LayoutGrid },
  { href: "/orders", label: "Заявки", icon: ClipboardList },
  { href: "/clients", label: "Клиенты", icon: Users },
  { href: "/analytics", label: "Аналитика", icon: BarChart3 },
  { href: "/users", label: "Пользователи", icon: UserCog, adminOnly: true },
  { href: "/settings", label: "Настройки", icon: Settings },
];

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
  const items = NAV.filter((item) => !item.adminOnly || role === "ADMIN");

  return (
    <nav className={cn("flex-1 space-y-1 py-2", collapsed ? "px-2" : "px-3")}>
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-label={collapsed ? item.label : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-md py-2 text-sm font-medium transition-colors",
              collapsed ? "justify-center px-0" : "px-3",
              active
                ? "bg-sidebar-active text-sidebar-active-foreground shadow-sm"
                : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {collapsed ? (
              // Подсказка при наведении на иконку.
              <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-md group-hover:block group-focus-visible:block">
                {item.label}
              </span>
            ) : (
              item.label
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      href="/leads"
      className={cn("flex items-center gap-3 py-4", collapsed ? "justify-center px-2" : "px-5")}
      title={collapsed ? "Детроид" : undefined}
    >
      <Logo
        className={cn("shrink-0 text-sidebar-foreground", collapsed ? "h-10 w-10" : "h-11 w-11")}
      />
      {!collapsed && (
        <div>
          <div className="text-sm font-semibold leading-tight">Детроид</div>
          <div className="text-xs text-sidebar-muted">Логистика</div>
        </div>
      )}
    </Link>
  );
}

/** Боковое меню на компьютере (сворачивается до иконок). */
export function Sidebar({
  role,
  initialCollapsed = false,
}: {
  role: Role;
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
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex",
        collapsed ? "w-16" : "w-64",
      )}
      data-collapsed={collapsed ? "true" : "false"}
    >
      <Brand collapsed={collapsed} />
      <NavLinks role={role} collapsed={collapsed} />

      <div
        className={cn(
          "flex items-center border-t border-sidebar-border py-3 text-xs text-sidebar-muted",
          collapsed ? "justify-center px-2" : "justify-between px-5",
        )}
      >
        {!collapsed && <span>Версия {APP_VERSION}</span>}
        <button
          type="button"
          onClick={toggle}
          className="rounded-md p-1.5 hover:bg-sidebar-accent hover:text-sidebar-foreground"
          title={collapsed ? "Развернуть меню" : "Свернуть меню"}
          aria-label={collapsed ? "Развернуть меню" : "Свернуть меню"}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}

/** Выезжающее меню на телефоне (открывается кнопкой в шапке). */
export function MobileNav({
  role,
  open,
  onClose,
}: {
  role: Role;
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
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <aside className="absolute inset-y-0 left-0 flex w-64 max-w-[85vw] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-xl">
        <div className="flex items-center justify-between pr-3">
          <Brand />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground"
            aria-label="Закрыть меню"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <NavLinks role={role} onNavigate={onClose} />
        <div className="px-5 py-4 text-xs text-sidebar-muted">Версия {APP_VERSION}</div>
      </aside>
    </div>
  );
}
