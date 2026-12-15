import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { AreaMore } from "./area-more";

export type NavItem = { label: string; icon: LucideIcon; link?: string; active?: boolean };

/** Sidebar on wide screens, a short bottom bar on phones with «المزيد» for every other section. Items without a link show as disabled with «قريباً». */
export function AreaNav({ label, items, mobile }: { label: string; items: NavItem[]; mobile: string[] }) {
  return (
    <>
      <nav aria-label={label} className="hidden w-56 shrink-0 lg:block">
        <ul className="sticky top-24 space-y-1">
          {items.map((it) => (
            <li key={it.label}>
              {it.link ? (
                <Link href={it.link} aria-current={it.active ? "page" : undefined}
                  className={cn("flex items-center gap-3 rounded-control px-3 py-2.5 text-sm font-medium",
                    it.active ? "bg-jolt-50 text-jolt" : "text-ink hover:bg-ink/5")}>
                  <it.icon className="size-4" aria-hidden /> {it.label}
                </Link>
              ) : (
                <span aria-disabled="true" className="flex items-center gap-3 rounded-control px-3 py-2.5 text-sm text-muted/70">
                  <it.icon className="size-4" aria-hidden /> {it.label}
                  <span className="ms-auto rounded-full bg-ink/5 px-2 py-0.5 text-[10px] font-semibold text-muted">قريباً</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label={label} className="fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-white/95 backdrop-blur-md lg:hidden">
        <ul className="mx-auto grid max-w-md auto-cols-fr grid-flow-col">
          {items.filter((it) => mobile.includes(it.label)).map((it) => (
            <li key={it.label}>
              {it.link ? (
                <Link href={it.link} aria-current={it.active ? "page" : undefined}
                  className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", it.active ? "text-jolt" : "text-ink")}>
                  <it.icon className="size-5" aria-hidden /> {it.label}
                </Link>
              ) : (
                <span aria-disabled="true" className="flex flex-col items-center gap-1 py-2.5 text-[11px] text-muted/70">
                  <it.icon className="size-5" aria-hidden /> {it.label} <span className="sr-only">(قريباً)</span>
                </span>
              )}
            </li>
          ))}
          {items.length > mobile.length && <li><AreaMore items={items} /></li>}
        </ul>
      </nav>
    </>
  );
}
