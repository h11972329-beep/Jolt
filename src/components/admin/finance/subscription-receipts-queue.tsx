import { Button } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import { ActForm, smallInput, type Act } from "./act-form";

export type AdminSubscriptionTransfer = {
  paymentId: string; reference: string; ownerName: string | null; ownerEmail: string | null; planName: string;
  amount: number; receiptUrl: string | null; uploadedAt: string;
};

/** Owners' subscription transfers waiting for the admin: confirm (starts or extends a month) or reject with a reason. */
export function SubscriptionReceiptsQueue({ rows, confirm, reject }: { rows: AdminSubscriptionTransfer[]; confirm: Act; reject: Act }) {
  if (!rows.length) return <p className="text-sm text-muted">لا اشتراكات بانتظار المراجعة</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.paymentId} className="space-y-3 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <span dir="ltr" className="font-mono text-sm font-bold">{r.reference}</span>
            <span className="font-bold">{formatSAR(r.amount)}</span>
          </div>
          <p className="text-sm text-ink">باقة {r.planName} · {r.ownerName ?? "—"}</p>
          {r.ownerEmail && <p dir="ltr" className="text-end text-xs text-muted">{r.ownerEmail}</p>}
          {r.receiptUrl
            ? <a href={r.receiptUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-semibold text-jolt hover:underline">عرض الإيصال</a>
            : <p className="text-xs text-danger">تعذّر تحميل الإيصال</p>}
          <ActForm action={confirm} hidden={{ payment: r.paymentId }}>
            <Button size="sm">تأكيد وتفعيل الاشتراك</Button>
          </ActForm>
          <ActForm action={reject} hidden={{ payment: r.paymentId }}>
            <label className="flex flex-col gap-1 text-xs text-muted">
              سبب الرفض
              <input name="reason" required minLength={3} maxLength={300} className={smallInput} />
            </label>
            <Button size="sm" variant="outline">رفض</Button>
          </ActForm>
        </li>
      ))}
    </ul>
  );
}
