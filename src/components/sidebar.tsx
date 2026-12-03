"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  ShoppingCart,
  Users,
  BarChart3,
  Settings,
  Truck,
  UserCog,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Role } from "@/lib/types";

const NAV: {
  href: string;
  label: string;
  icon: typeof LayoutGrid;
  adminOnly?: boolean;
}[] = [
  { href: "/leads", label: "Лиды", icon: LayoutGrid },
  { href: "/orders", label: "Заказы", icon: ShoppingCart },
  { href: "/clients", label: "База клиентов", icon: Users },
  { href: "/analytics", label: "Аналитика", icon: BarChart3 },
  { href: "/users", label: "Пользователи", icon: UserCog, adminOnly: true },
  { href: "/settings", label: "Настройки", icon: Settings },
];

export function Sidebar({ role }: { role: Role }) {
  const pathname = usePathname();
  const items = NAV.filter((item) => !item.adminOnly || role === "ADMIN");

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r bg-card md:flex">
      <div className="flex items-center gap-2 px-5 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Truck className="h-5 w-5" />
        </div>
        <div>
          <div className="text-sm font-semibold leading-tight">Детройд</div>
          <div className="text-xs text-muted-foreground">Логистика</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-2">
        {items.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="px-5 py-4 text-xs text-muted-foreground">
        Версия 0.3
      </div>
    </aside>
  );
}
