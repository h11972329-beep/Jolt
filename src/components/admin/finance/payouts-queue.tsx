import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import { ActForm, smallInput, type Act } from "./act-form";

export type AdminPayout = {
  id: string; beneficiary: string; amount: number; status: "pending" | "approved" | "sent" | "failed";
  iban: string | null; bankReference: string | null; at: string; isTest: boolean;
};

/** Pending payouts are approved (re-checked against the bank account and balance), then marked sent with the bank's
 *  transfer reference, or failed. */
export function PayoutsQueue({ rows, act }: { rows: AdminPayout[]; act: Act }) {
  if (!rows.length) return <p className="text-sm text-muted">لا تحويلات بانتظار الإجراء</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{r.beneficiary}</span>
            <span className="font-bold">{formatSAR(r.amount)}</span>
            <Badge tone={r.status === "approved" ? "blue" : "amber"}>{r.status === "approved" ? "معتمد" : "بانتظار الاعتماد"}</Badge>
            {r.isTest && <Badge tone="gray">تجريبي</Badge>}
          </div>
          {r.iban && <p className="text-xs text-muted">الآيبان <span dir="ltr" className="font-mono">{r.iban}</span></p>}
          {r.status === "pending" && (
            <ActForm action={act} hidden={{ id: r.id }}>
              <Button size="sm" name="decision" value="approve">اعتماد</Button>
              <Button size="sm" variant="outline" name="decision" value="failed">تعذّر التحويل</Button>
            </ActForm>
          )}
          {r.status === "approved" && (
            <ActForm action={act} hidden={{ id: r.id }}>
              <label className="sr-only" htmlFor={`ref-${r.id}`}>مرجع التحويل البنكي</label>
              <input id={`ref-${r.id}`} name="reference" required dir="ltr" placeholder="مرجع التحويل" className={smallInput} />
              <Button size="sm" variant="success" name="decision" value="sent">تم التحويل</Button>
              <Button size="sm" variant="outline" name="decision" value="failed" formNoValidate>تعذّر التحويل</Button>
            </ActForm>
          )}
        </li>
      ))}
    </ul>
  );
}
