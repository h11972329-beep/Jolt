import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import { formatClock } from "@/lib/booking/stay";
import { formatDateAr } from "@/lib/dates";
import { ActForm, smallInput, type Act } from "./act-form";

export type AdminTransfer = {
  paymentId: string; reference: string; bookingReference: string; propertyName: string; guestName: string | null; guestPhone: string | null;
  /** Riyadh "YYYY-MM-DDTHH:MM". */
  checkIn: string; due: number; bookingStatus: string; ownerNote: string | null; late: boolean;
  receiptUrl: string | null; uploadedAt: string; isTest: boolean;
};

const OWNER: Partial<Record<string, string>> = { rejected: "اعتذر المالك", cancelled: "ألغاه المالك" };
const riyals = (halalas: number) => (halalas % 100 === 0 ? String(halalas / 100) : (halalas / 100).toFixed(2));

/** Bank-transfer receipts waiting for the admin, nearest check-in first: confirm the amount that arrived, or reject. */
export function TransferReceiptsQueue({ rows, confirm, reject }: { rows: AdminTransfer[]; confirm: Act; reject: Act }) {
  if (!rows.length) return <p className="text-sm text-muted">لا إيصالات بانتظار المراجعة</p>;
  return (
    <ul className="divide-y divide-line/70">
      {rows.map((r) => (
        <li key={r.paymentId} className="space-y-3 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <span dir="ltr" className="font-mono text-sm font-bold">{r.bookingReference}</span>
            <span className="font-bold">{formatSAR(r.due)}</span>
            {r.late && <Badge tone="red">إيصال متأخر</Badge>}
            {OWNER[r.bookingStatus] && <Badge tone="amber">{OWNER[r.bookingStatus]}</Badge>}
            {r.isTest && <Badge tone="gray">تجريبي</Badge>}
          </div>
          <p className="text-sm text-ink">
            {r.propertyName} · الدخول {formatDateAr(r.checkIn.slice(0, 10))} {formatClock(r.checkIn.slice(11))}
          </p>
          <p className="text-sm text-muted">
            {r.guestName ?? "—"}{r.guestPhone && <> · <span dir="ltr">{r.guestPhone}</span></>}
          </p>
          {r.ownerNote && OWNER[r.bookingStatus] && <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">سبب المالك: {r.ownerNote}</p>}
          {r.receiptUrl
            ? <a href={r.receiptUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-semibold text-jolt hover:underline">عرض الإيصال</a>
            : <p className="text-xs text-danger">تعذّر تحميل الإيصال</p>}
          <ActForm action={confirm} hidden={{ payment: r.paymentId }}>
            <label className="flex flex-col gap-1 text-xs text-muted">
              المبلغ المستلم (ر.س)
              <input name="received" required inputMode="decimal" dir="ltr" defaultValue={riyals(r.due)} className={smallInput} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              مرجع التحويل (اختياري)
              <input name="reference" dir="ltr" maxLength={100} className={smallInput} />
            </label>
            <Button size="sm">تأكيد الدفع</Button>
          </ActForm>
          <ActForm action={reject} hidden={{ payment: r.paymentId }}>
            <label className="flex flex-col gap-1 text-xs text-muted">
              سبب الرفض
              <input name="reason" required maxLength={500} className={smallInput} />
            </label>
            <Button size="sm" variant="outline">رفض</Button>
          </ActForm>
        </li>
      ))}
    </ul>
  );
}
