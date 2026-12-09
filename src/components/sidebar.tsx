"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  ClipboardList,
  PhoneCall,
  Users,
  Truck,
  MapPin,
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
import { PlanWidget } from "@/components/plan/plan-progress";
import type { Role, SessionUser, SidebarPlan } from "@/lib/types";

const APP_VERSION = "0.19.12";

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
      { href: "/carriers", label: "Перевозчики", icon: Truck },
      { href: "/cities", label: "Города", icon: MapPin },
      { href: "/calls", label: "Звонки", icon: PhoneCall },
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

/** Счётчики у пунктов меню: «Звонки» — на сегодня и просроченные (0.17.0). */
type NavBadges = { "/calls"?: number };

function badgeTitle(n: number): string {
  return `Звонков на сегодня и просроченных: ${n}`;
}

function NavLinks({
  role,
  collapsed = false,
  onNavigate,
  badges = {},
}: {
  role: Role;
  collapsed?: boolean;
  onNavigate?: () => void;
  badges?: NavBadges;
}) {
  const pathname = usePathname();
  // Подсказка свёрнутого меню (0.19.12): одна на всё меню, position: fixed —
  // рисуется поверх страницы. Раньше она была внутри прокручиваемого списка:
  // список её обрезал, а браузер вместо подсказки показывал полосу прокрутки вбок.
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  useEffect(() => {
    if (!collapsed) setTip(null);
  }, [collapsed]);
  const showTip = (el: HTMLElement, text: string) => {
    const r = el.getBoundingClientRect();
    setTip({ text, top: r.top + r.height / 2, left: r.right });
  };
  const hideTip = () => setTip(null);

  return (
    <>
      <nav className="flex-1 overflow-y-auto overflow-x-hidden" onScroll={hideTip}>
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
                  const badge = badges[item.href as keyof NavBadges] ?? 0;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => {
                        hideTip();
                        onNavigate?.();
                      }}
                      onMouseEnter={collapsed ? (e) => showTip(e.currentTarget, tipText(item.label, badge)) : undefined}
                      onMouseLeave={collapsed ? hideTip : undefined}
                      onFocus={collapsed ? (e) => showTip(e.currentTarget, tipText(item.label, badge)) : undefined}
                      onBlur={collapsed ? hideTip : undefined}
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
                      {!collapsed && item.label}
                      {badge > 0 &&
                        (collapsed ? (
                          <span
                            data-nav-badge={item.href}
                            title={badgeTitle(badge)}
                            className="absolute right-1.5 top-1 min-w-[1.0625rem] rounded-full bg-destructive px-1 text-center font-mono text-[0.625rem] font-semibold leading-[1.0625rem] text-destructive-foreground"
                          >
                            {badge > 99 ? "99+" : badge}
                          </span>
                        ) : (
                          <span
                            data-nav-badge={item.href}
                            title={badgeTitle(badge)}
                            className="ml-auto min-w-[1.375rem] rounded-full bg-destructive px-1.5 text-center font-mono text-[0.6875rem] font-semibold leading-5 text-destructive-foreground"
                          >
                            {badge > 99 ? "99+" : badge}
                          </span>
                        ))}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
      {collapsed && tip && (
        <span
          role="tooltip"
          data-nav-tip
          className="pointer-events-none fixed z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-md"
          style={{ top: tip.top, left: tip.left }}
        >
          {tip.text}
        </span>
      )}
    </>
  );
}

/** Текст подсказки свёрнутого меню: «Звонки · 4» при просроченных звонках. */
function tipText(label: string, badge: number): string {
  return badge > 0 ? `${label} · ${badge}` : label;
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
  initialCollapsed = true,
  dueCalls = 0,
  plan = null,
}: {
  user: SessionUser;
  initialCollapsed?: boolean;
  /** Звонки на сегодня и просроченные — счётчик у «Звонков» (0.17.0). */
  dueCalls?: number;
  /** План по марже на текущий месяц (0.19.2): свой у менеджера, команды у Admin. */
  plan?: SidebarPlan | null;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "closed" : "open"}; path=/; max-age=31536000; samesite=lax`;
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
      <NavLinks role={user.role} collapsed={collapsed} badges={{ "/calls": dueCalls }} />

      <div className="mt-2 space-y-1 border-t pt-3">
        {plan && <PlanWidget data={plan} collapsed={collapsed} />}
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
  dueCalls = 0,
  plan = null,
}: {
  user: SessionUser;
  open: boolean;
  onClose: () => void;
  dueCalls?: number;
  plan?: SidebarPlan | null;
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
        <NavLinks role={user.role} onNavigate={onClose} badges={{ "/calls": dueCalls }} />
        <div className="mt-2 border-t pt-3">
          {plan && <PlanWidget data={plan} />}
          <ProfileMenu user={user} />
          <div className="px-2 pt-2 text-[0.6875rem] text-ink-3">Версия {APP_VERSION}</div>
        </div>
      </aside>
    </div>
  );
}
