import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatSAR } from "@/lib/money";

export type PayoutRow = { id: string; amount: number; status: "pending" | "approved" | "sent" | "failed"; bankReference: string | null; at: string; isTest: boolean };

const STATUS: Record<PayoutRow["status"], { label: string; tone: BadgeTone }> = {
  pending: { label: "قيد المراجعة", tone: "amber" },
  approved: { label: "معتمد", tone: "blue" },
  sent: { label: "حُوِّل", tone: "green" },
  failed: { label: "تعذّر التحويل", tone: "red" },
};
const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" });

export function PayoutsList({ rows }: { rows: PayoutRow[] }) {
  if (!rows.length) return <EmptyState title="لا توجد تحويلات بعد" description="تُنشأ التحويلات أسبوعياً من الرصيد المتاح." />;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <p className="font-semibold text-ink">{formatSAR(r.amount)}</p>
            <p className="text-xs text-muted">
              {day.format(new Date(r.at))}
              {r.bankReference && <> · مرجع البنك <span dir="ltr">{r.bankReference}</span></>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {r.isTest && <Badge tone="gray">تجريبي</Badge>}
            <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
          </div>
        </li>
      ))}
    </ul>
  );
}
