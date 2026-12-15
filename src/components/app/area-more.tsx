"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { NavItem } from "./area-nav";

/** The phone bar's «المزيد»: a sheet with every section, so none is out of reach on a small screen. */
export function AreaMore({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}
        className={cn("flex w-full flex-col items-center gap-1 py-2.5 text-[11px] font-medium", open ? "text-jolt" : "text-ink")}>
        <Menu className="size-5" aria-hidden /> المزيد
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" tabIndex={-1} aria-hidden className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label="كل الأقسام"
            className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-2xl bg-white p-4 pb-8 shadow-lift">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-base font-bold text-ink">كل الأقسام</p>
              <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="إغلاق"
                className="grid size-9 place-items-center rounded-full hover:bg-ink/5"><X className="size-5" aria-hidden /></button>
            </div>
            <ul className="grid grid-cols-3 gap-2">
              {items.map((it) => (
                <li key={it.label}>
                  {it.link ? (
                    <Link href={it.link} onClick={() => setOpen(false)} aria-current={it.active ? "page" : undefined}
                      className={cn("flex h-full flex-col items-center gap-1.5 rounded-control border border-line/70 p-3 text-center text-xs font-medium",
                        it.active ? "border-jolt bg-jolt-50 text-jolt" : "text-ink")}>
                      <it.icon className="size-5" aria-hidden /> {it.label}
                    </Link>
                  ) : (
                    <span aria-disabled="true" className="flex h-full flex-col items-center gap-1.5 rounded-control border border-line/50 p-3 text-center text-xs text-muted/70">
                      <it.icon className="size-5" aria-hidden /> {it.label} <span className="text-[10px]">قريباً</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
