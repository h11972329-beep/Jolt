import Link from "next/link";
import { MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export type ReachRow = {
  propertyId: string; propertyName: string; city: string; slug: string | null; shown: boolean; orders: number; completed: number;
};

/** Under a service card: in how many chalets guests can order it now, how many orders it brought, and from where. */
export function ServiceReach({ rows }: { rows: ReachRow[] }) {
  if (!rows.length) return <p className="text-xs text-muted">لم يضفها أي شاليه بعد</p>;
  const shown = rows.filter((r) => r.shown).length;
  const orders = rows.reduce((n, r) => n + r.orders, 0);
  return (
    <details className="group text-sm">
      <summary className="cursor-pointer list-none font-semibold text-jolt marker:hidden">
        <span>معروضة في {shown} شاليه · {orders} طلب</span>
        <span className="ms-2 text-xs font-normal text-muted group-open:hidden">الشاليهات</span>
      </summary>
      <ul className="mt-2 divide-y divide-line/70 rounded-control bg-canvas px-3">
        {rows.map((r) => (
          <li key={r.propertyId} className="flex items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              {r.slug
                ? <Link href={`/c/${r.slug}`} target="_blank" className="block truncate font-semibold text-ink hover:text-jolt">{r.propertyName}</Link>
                : <span className="block truncate font-semibold text-ink">{r.propertyName}</span>}
              <span className="flex items-center gap-1 text-xs text-muted"><MapPin className="size-3" aria-hidden />{r.city}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!r.shown && <Badge tone="gray">متوقفة</Badge>}
              <span className="font-bold text-ink">{r.orders} طلب</span>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
