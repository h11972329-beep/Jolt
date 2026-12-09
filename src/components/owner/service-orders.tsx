import { formatSAR } from "@/lib/money";
import { formatDateAr } from "@/lib/dates";
import { StatusBadge } from "@/components/ui/status-badge";
import type { OwnerServiceOrder } from "@/lib/orders/data.server";
import type { OrderStatus } from "@/lib/status";

const LIVE: OrderStatus[] = ["awaiting_provider", "accepted", "on_the_way", "arrived"];

/** The owner's share: recorded once completed, otherwise estimated from the order's commission snapshot. */
function share(o: OwnerServiceOrder): string | null {
  if (o.owner_amount !== null) return `حصتك ${formatSAR(o.owner_amount)}`;
  if (!LIVE.includes(o.status) || !o.commission_snapshot) return null;
  return `حصتك التقديرية ${formatSAR(Math.floor((o.price * o.commission_snapshot.owner_pct) / 10000))}`;
}

/** Service orders placed on this chalet (no provider identity). */
export function ServiceOrders({ orders }: { orders: OwnerServiceOrder[] }) {
  if (!orders.length) return <p className="text-sm text-muted">لا توجد طلبات خدمات على هذا الشاليه بعد</p>;
  return (
    <ul className="divide-y divide-line/70">
      {orders.map((o) => {
        const s = share(o);
        return (
          <li key={o.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
            <div className="min-w-0">
              <p className="font-semibold text-ink">{o.service_name}</p>
              <p className="text-muted">{o.guest_name} · {formatDateAr(o.scheduled_at)}</p>
              <p className="text-xs text-muted" dir="ltr">{o.reference}</p>
            </div>
            <div className="text-end">
              <StatusBadge kind="order" status={o.status} />
              <p className="mt-1 text-ink">{formatSAR(o.total)}</p>
              {s && <p className="text-xs font-semibold text-green-700">{s}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
