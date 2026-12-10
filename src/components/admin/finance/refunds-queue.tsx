import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import { ActForm, smallInput, type Act } from "./act-form";

export type AdminRefund = {
  id: string; paymentId: string; reference: string; amount: number; reason: string; status: "pending" | "failed";
  gateway: string; at: string; isTest: boolean;
  /** Bank-transfer refunds go to the guest's own account, given on the tracking page. */
  customerIban?: string | null; customerName?: string | null;
  /** To reach the guest while their IBAN is missing. */
  guestPhone?: string | null;
};

const REASON: Record<string, string> = {
  guest_cancel: "إلغاء الضيف", owner_reject: "رفض المالك", provider_reject: "رفض المزود", expired: "انتهاء المهلة", late_payment: "دفع متأخر",
  guest_cancelled: "إلغاء الضيف", owner_rejected: "رفض المالك", owner_cancelled: "إلغاء المالك", approval_expired: "انتهاء المهلة",
  overpaid: "مبلغ زائد", underpaid: "مبلغ ناقص",
};

/** Refunds not sent yet: gateway refunds that failed can be retried; manual ones are sent by bank and recorded. */
export function RefundsQueue({ rows, retry, markManual }: { rows: AdminRefund[]; retry: Act; markManual: Act }) {
  if (!rows.length) return <p className="text-sm text-muted">لا استردادات معلّقة</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span dir="ltr" className="font-mono text-xs">{r.reference}</span>
            <span className="font-bold">{formatSAR(r.amount)}</span>
            <span className="text-xs text-muted">{REASON[r.reason] ?? r.reason}</span>
            <Badge tone={r.status === "failed" ? "red" : "amber"}>{r.status === "failed" ? "فشل" : "معلّق"}</Badge>
            {r.isTest && <Badge tone="gray">تجريبي</Badge>}
          </div>
          {r.gateway === "bank_transfer" && (r.customerIban
            ? <p className="text-sm text-ink">إلى <span dir="ltr" className="font-mono">{r.customerIban}</span> · <span>{r.customerName}</span></p>
            : <p className="text-sm text-amber-700">بانتظار آيبان الضيف
                {r.guestPhone && <> · <a href={`tel:${r.guestPhone}`} dir="ltr" className="font-semibold underline">{r.guestPhone}</a></>}</p>)}
          {r.gateway === "manual" || r.gateway === "bank_transfer" ? (
            <ActForm action={markManual} hidden={{ id: r.id }}>
              <label className="sr-only" htmlFor={`rf-${r.id}`}>مرجع التحويل البنكي</label>
              <input id={`rf-${r.id}`} name="reference" required dir="ltr" placeholder="مرجع التحويل" className={smallInput}
                disabled={r.gateway === "bank_transfer" && !r.customerIban} />
              <Button size="sm" disabled={r.gateway === "bank_transfer" && !r.customerIban}>تسجيل الاسترداد</Button>
            </ActForm>
          ) : r.status === "failed" ? (
            <ActForm action={retry} hidden={{ payment: r.paymentId }}>
              <Button size="sm" variant="outline">إعادة المحاولة</Button>
            </ActForm>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
