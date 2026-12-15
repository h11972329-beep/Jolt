import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatSAR } from "@/lib/money";
import { PAYMENT_STATE_LABEL, STATUS_LABEL, STATUS_TONE, type OrderRow } from "@/lib/purchases/orders";

const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeZone: "Asia/Riyadh" });

/** Orders newest first; each opens its page under `base`. */
export function OrderList({ rows, base, side }: { rows: OrderRow[]; base: string; side: "owner" | "supplier" }) {
  if (rows.length === 0) return <EmptyState title="لا توجد طلبات" description={side === "owner" ? "اطلب من صفحة أي منتج في أسعار شركاء Jolt." : "تظهر هنا طلبات الشراء من ملاك الشاليهات."} />;
  return (
    <ul className="divide-y divide-line rounded-card border border-line bg-white">
      {rows.map((r) => (
        <li key={r.id} className="flex items-start gap-3 p-4">
          {r.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.coverUrl} alt="" className="size-14 shrink-0 rounded-control object-cover" />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <Link href={`${base}/${r.id}`} className="block font-semibold text-ink hover:text-jolt">
              {r.productName}{r.variantName && ` — ${r.variantName}`}
            </Link>
            <p className="text-xs text-muted">
              <span dir="ltr" className="font-mono">{r.reference}</span> · {side === "owner" ? r.supplierName : `${r.ownerName} · ${r.city}`} · {day.format(new Date(r.createdAt))}
            </p>
            <div className="flex flex-wrap gap-2">
              <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
              <Badge tone={r.paymentState === "paid" ? "green" : r.paymentState === "unpaid" ? "gray" : "amber"}>{PAYMENT_STATE_LABEL[r.paymentState]}</Badge>
              {r.needsOwnerApproval && <Badge tone="gold">{side === "owner" ? "تعديل ينتظر موافقتك" : "بانتظار موافقة المالك"}</Badge>}
            </div>
          </div>
          <p className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatSAR(r.total)}</p>
        </li>
      ))}
    </ul>
  );
}
