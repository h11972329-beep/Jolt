"use client";
import { usePathname, useRouter } from "next/navigation";

/** Shown only when the owner has more than one property; switches the page's ?p=. */
export function PropertySwitcher({ current, all }: { current: string; all: { id: string; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  if (all.length < 2) return null;
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted">الشاليه:</span>
      <select value={current} onChange={(e) => router.push(`${path}?p=${e.target.value}`)}
        className="h-10 max-w-[14rem] truncate rounded-control border border-line bg-white px-3 text-sm focus:border-jolt focus:outline-none">
        {all.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );
}
