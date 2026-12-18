"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, CalendarRange, Dumbbell, BicepsFlexed } from "lucide-react";
import { cx } from "./ui";

const TABS = [
  { href: "/exercises", label: "Exercises", icon: BicepsFlexed, match: (p: string) => p.startsWith("/exercises") },
  { href: "/schedule", label: "Schedule", icon: CalendarRange, match: (p: string) => p.startsWith("/schedule") },
  {
    href: "/calendar",
    label: "Calendar",
    icon: CalendarDays,
    match: (p: string) => p.startsWith("/calendar") || p.startsWith("/session"),
  },
  { href: "/", label: "Workout", icon: Dumbbell, match: (p: string) => p === "/" || p.startsWith("/settings") },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/92 backdrop-blur-md"
    >
      <ul className="mx-auto grid h-16 max-w-xl grid-cols-4">
        {TABS.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                  active ? "text-fg" : "text-faint",
                )}
              >
                <Icon size={22} strokeWidth={active ? 2.2 : 1.8} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
