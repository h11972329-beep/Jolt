import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatSAR } from "@/lib/money";
import { NEGOTIATION_STATUS_LABEL, NEGOTIATION_STATUS_TONE, type NegotiationRow } from "@/lib/negotiations/negotiations";

const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeZone: "Asia/Riyadh" });

/** Negotiations, latest offer first; each opens its page under `base`. */
export function NegotiationList({ rows, base }: { rows: NegotiationRow[]; base: string }) {
  if (rows.length === 0) {
    return <EmptyState title="لا توجد مفاوضات" description="ابدأ التفاوض من صفحة أي منتج في أسعار شركاء Jolt." />;
  }
  return (
    <ul className="divide-y divide-line rounded-card border border-line bg-white">
      {rows.map((r) => (
        <li key={r.id} className="flex items-start gap-3 p-4">
          {r.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.coverUrl} alt="" className="size-14 shrink-0 rounded-control object-cover" />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <Link href={`${base}/${r.id}`} className="block font-semibold text-ink hover:text-jolt">{r.productName}</Link>
            <p className="text-xs text-muted">
              <span dir="ltr" className="font-mono">{r.reference}</span> · {r.role === "owner" ? r.supplierName : `${r.ownerName} · ${r.city}`}
              {r.lastOfferAt && <> · {day.format(new Date(r.lastOfferAt))}</>}
            </p>
            <div className="flex flex-wrap gap-2">
              <Badge tone={NEGOTIATION_STATUS_TONE[r.status]}>{NEGOTIATION_STATUS_LABEL[r.status]}</Badge>
              {r.status === "open" && (r.turn === r.role
                ? <Badge tone="blue">دورك للرد</Badge>
                : <Badge tone="gray">بانتظار الطرف الآخر</Badge>)}
            </div>
          </div>
          <p className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatSAR(r.unitPrice)}<span className="block text-xs font-normal text-muted">للوحدة × {r.quantity}</span></p>
        </li>
      ))}
    </ul>
  );
}
