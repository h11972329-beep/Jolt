import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { formatSAR } from "@/lib/money";
import { STATUS_LABEL, STATUS_TONE, type OrderStatus } from "@/lib/purchases/orders";
import { NEGOTIATION_STATUS_LABEL, NEGOTIATION_STATUS_TONE, type NegotiationStatus } from "@/lib/negotiations/negotiations";
import type { PartnerListKind, PartnerListRow } from "@/lib/oversight/oversight";

const KIND_LABEL: Record<PartnerListKind, string> = { orders: "الطلبات", negotiations: "المفاوضات", inquiries: "الاستفسارات" };
export const STATUS_OPTIONS: Record<PartnerListKind, { value: string; label: string }[]> = {
  orders: [{ value: "active", label: "الطلبات الجارية" }, ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))],
  negotiations: Object.entries(NEGOTIATION_STATUS_LABEL).map(([value, label]) => ({ value, label })),
  inquiries: [{ value: "open", label: "مفتوحة" }, { value: "closed", label: "مغلقة" }],
};
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("ar-SA-u-nu-latn", { dateStyle: "medium" }) : "");

/** Orders / negotiations / inquiries; `query` keeps the other filters (city, supplier, search) across tabs. */
export function PartnerKindTabs({ current, query }: { current: PartnerListKind; query: string }) {
  return (
    <nav aria-label="نوع السجل" className="flex flex-wrap gap-2">
      {(Object.keys(KIND_LABEL) as PartnerListKind[]).map((k) => (
        <Link key={k} href={`/admin/partners?kind=${k}${query ? `&${query}` : ""}`} aria-current={k === current ? "page" : undefined}
          className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", k === current ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink hover:bg-jolt-50")}>
          {KIND_LABEL[k]}
        </Link>
      ))}
    </nav>
  );
}

function StatusCell({ kind, status }: { kind: PartnerListKind; status: string }) {
  if (kind === "orders") return <Badge tone={STATUS_TONE[status as OrderStatus] ?? "gray"}>{STATUS_LABEL[status as OrderStatus] ?? status}</Badge>;
  if (kind === "negotiations") return <Badge tone={NEGOTIATION_STATUS_TONE[status as NegotiationStatus] ?? "gray"}>{NEGOTIATION_STATUS_LABEL[status as NegotiationStatus] ?? status}</Badge>;
  return <Badge tone={status === "open" ? "blue" : "gray"}>{status === "open" ? "مفتوحة" : "مغلقة"}</Badge>;
}

/** Read-only rows: each opens its admin detail page; the supplier name opens its performance page. */
export function PartnerListTable({ kind, rows }: { kind: PartnerListKind; rows: PartnerListRow[] }) {
  if (rows.length === 0) return <p className="py-8 text-center text-sm text-muted">لا توجد سجلات تطابق التصفية.</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <div className="min-w-0 space-y-1">
            <Link href={`/admin/partners/${kind}/${r.id}`} className="font-semibold text-jolt">{r.reference ? `${r.reference} · ` : ""}{r.productName}</Link>
            <p className="text-xs text-muted">
              <Link href={`/admin/partners/suppliers/${r.supplierId}`} className="font-semibold text-ink underline-offset-2 hover:underline">{r.supplierName}</Link>
              {" · "}{r.ownerName} · {r.city} · {day(r.activityAt)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {r.total !== null && <span className="font-semibold">{formatSAR(r.total)}</span>}
            {r.lastPrice !== null && <span className="text-muted">آخر عرض {formatSAR(r.lastPrice)}</span>}
            {r.messages !== null && <span className="text-muted">{r.messages} رسائل</span>}
            {r.stale && <Badge tone="red">متأخر</Badge>}
            <StatusCell kind={kind} status={r.status} />
          </div>
        </li>
      ))}
    </ul>
  );
}
