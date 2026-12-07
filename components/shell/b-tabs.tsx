"use client";

import { CalendarCheck, Carrot, ChartColumn, Settings2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { canManage } from "@/lib/auth/roles";
import type { MemberRole } from "@/lib/db/schema/enums";

type Tab = { href: string; label: string; icon: LucideIcon; managerOnly: boolean };

const TABS: Tab[] = [
  { href: "/today", label: "Today", icon: CalendarCheck, managerOnly: false },
  { href: "/ingredients", label: "Stock", icon: Carrot, managerOnly: true },
  { href: "/reports", label: "Reports", icon: ChartColumn, managerOnly: true },
  { href: "/manage", label: "Setup", icon: Settings2, managerOnly: true },
];

const startsWithAny = (pathname: string, bases: string[]) =>
  bases.some((base) => pathname === base || pathname.startsWith(`${base}/`));

/** Which tab a path lights up (DECISIONS.md 102): Setup is everything not named by another tab. */
export function activeTab(pathname: string): string {
  if (startsWithAny(pathname, ["/today", "/import", "/count", "/deliveries", "/waste"])) return "/today";
  if (startsWithAny(pathname, ["/ingredients"])) return "/ingredients";
  if (startsWithAny(pathname, ["/reports", "/unexplained-usage", "/history"])) return "/reports";
  return "/manage";
}

const tabClass = (active: boolean) =>
  cn(
    "group flex h-full w-full min-w-0 cursor-pointer flex-col items-center justify-center gap-1 px-1 text-center text-xs leading-tight font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-sidebar-ring",
    active ? "text-sidebar-title" : "text-sidebar-foreground hover:text-sidebar-accent-foreground",
  );

const pillClass = (active: boolean) =>
  cn(
    "flex h-7 w-14 items-center justify-center rounded-full transition-colors",
    active ? "bg-sidebar-primary text-sidebar-primary-foreground" : "group-hover:bg-sidebar-accent",
  );

/** Version B's bottom tab bar, on every screen size. Each role sees only the tabs it may open. */
/**
 * Version B's tabs. On a phone (placement "bottom") a bar fixed to the bottom
 * of the screen; from md up (placement "top") a row inside the top bar. Only
 * one of the two is displayed at a time. Each role sees only the tabs it may open.
 */
export function BTabs({ role, placement }: { role: MemberRole; placement: "bottom" | "top" }) {
  const current = activeTab(usePathname());
  const tabs = TABS.filter((tab) => !tab.managerOnly || canManage(role));
  if (placement === "top") {
    return (
      <nav aria-label="Main" className="hidden min-w-0 flex-1 md:block">
        <ul className="flex items-center justify-center gap-1">
          {tabs.map(({ href, label, icon: Icon }) => {
            const active = href === current;
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    active ? "bg-primary font-semibold text-primary-foreground" : "text-foreground hover:bg-accent",
                  )}
                >
                  <Icon className="size-[18px] shrink-0" aria-hidden />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="mx-auto flex h-(--tabbar-height) max-w-md">
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = href === current;
          return (
            <li key={href} className="min-w-0 flex-1">
              <Link href={href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
                <span className={pillClass(active)}>
                  <Icon className="size-5" aria-hidden />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
