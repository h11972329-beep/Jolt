import { Clock3, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatSAR } from "@/lib/money";

export type StuckOrder = {
  id: string; reference: string; status: string; is_test: boolean; reason: "overdue" | "auto_completed";
  scheduled_at: string; due_at: string; completed_at: string | null; total: number;
  service_name: string; property_name: string; business_name: string; provider_phone: string;
  guest_name: string; guest_phone: string;
};

const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** Service orders past their due time that are still open, and those completed automatically in the last 7 days. */
export function StuckOrders({ rows }: { rows: StuckOrder[] }) {
  return (
    <section aria-labelledby="stuck-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="stuck-h" className="flex items-center gap-2 font-bold text-ink"><Clock3 className="size-5 text-amber-600" aria-hidden /> طلبات خدمات عالقة</h2>
      <p className="mt-1 text-sm text-muted">طلبات تجاوزت موعدها ولم تكتمل، وطلبات أُكملت تلقائياً بعد ساعتين من موعدها لأن المزود لم يؤكد الاكتمال.</p>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted">لا طلبات عالقة</p>
      ) : (
        <ul className="mt-3 divide-y divide-line/70 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="space-y-1.5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={r.reason === "overdue" ? "amber" : "blue"}>{r.reason === "overdue" ? "متأخر عن موعده" : "أُكمل تلقائياً"}</Badge>
                <StatusBadge kind="order" status={r.status} />
                {r.is_test && <Badge tone="gray">تجريبي</Badge>}
                <span dir="ltr" className="font-mono text-xs text-muted">{r.reference}</span>
              </div>
              <p className="font-semibold text-ink">{r.service_name} · {r.property_name}</p>
              <p className="text-xs text-muted">
                الموعد {time.format(new Date(r.scheduled_at))}
                {r.completed_at && ` · أُكمل ${time.format(new Date(r.completed_at))}`} · <span className="font-semibold text-ink">{formatSAR(r.total)}</span>
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <a href={`tel:${r.provider_phone}`} className="inline-flex items-center gap-1 text-jolt hover:underline">
                  <Phone className="size-3.5" aria-hidden /> المزود: {r.business_name}
                </a>
                <a href={`tel:${r.guest_phone}`} className="inline-flex items-center gap-1 text-jolt hover:underline">
                  <Phone className="size-3.5" aria-hidden /> العميل: {r.guest_name}
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
