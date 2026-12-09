import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatSAR } from "@/lib/money";

export type EarningRow = { id: string; reference: string | null; gross: number; fee: number; net: number; at: string; isTest: boolean };

const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" });

/** Earned money per completed stay or order: what was paid, the gateway fee borne, and the net. */
export function EarningsList({ rows }: { rows: EarningRow[] }) {
  if (!rows.length) return <EmptyState title="لا توجد أرباح بعد" description="تظهر هنا المدفوعات الإلكترونية بعد اكتمال الحجز أو الطلب." />;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <p className="font-semibold text-ink"><span dir="ltr">{r.reference ?? "—"}</span></p>
            <p className="text-xs text-muted">
              {day.format(new Date(r.at))} · المبلغ {formatSAR(r.gross)}{r.fee > 0 && <> · رسوم الدفع {formatSAR(r.fee)}</>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {r.isTest && <Badge tone="gray">تجريبي</Badge>}
            <span className="font-bold text-ink">{formatSAR(r.net)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
