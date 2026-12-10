import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatSAR } from "@/lib/money";

export type AdminPayment = {
  id: string; reference: string; purpose: string; gateway: string; status: string; amount: number; fee: number; isTest: boolean; at: string;
  /** The gateway answered something that does not match (kept on the payment, nothing advanced); for a bank
   *  transfer, the admin's reason for rejecting the receipt. */
  note?: string | null;
};

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  initiated: { label: "بدأ", tone: "gray" }, paid: { label: "مدفوع", tone: "green" }, failed: { label: "فشل", tone: "red" },
  refunded: { label: "مسترد", tone: "blue" }, partially_refunded: { label: "مسترد جزئياً", tone: "blue" },
};
const PURPOSE: Record<string, string> = { booking: "حجز", service_order: "طلب خدمة", subscription: "اشتراك" };
const COLLECTED = new Set(["paid", "partially_refunded", "refunded"]);
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** Recent payments; the totals count real money only (sandbox payments are marked and left out). */
export function PaymentsTable({ rows }: { rows: AdminPayment[] }) {
  const real = rows.filter((r) => !r.isTest && COLLECTED.has(r.status));
  const collected = real.reduce((s, r) => s + r.amount, 0);
  const fees = real.reduce((s, r) => s + r.fee, 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-4 text-sm">
        <p>المحصّل: <span data-testid="total-collected" className="font-bold text-ink">{formatSAR(collected)}</span></p>
        <p>رسوم البوابة: <span data-testid="total-fees" className="font-bold text-ink">{formatSAR(fees)}</span></p>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted">لا مدفوعات بعد</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-xs text-muted">
              <tr><th className="py-2 text-start">المرجع</th><th className="text-start">النوع</th><th className="text-start">المبلغ</th><th className="text-start">الرسوم</th><th className="text-start">الحالة</th><th className="text-start">الوقت</th></tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2"><span dir="ltr" className="font-mono text-xs">{r.reference}</span>{r.gateway === "manual" && <span className="ms-1 text-xs text-muted">(يدوي)</span>}</td>
                  <td>{PURPOSE[r.purpose] ?? r.purpose}</td>
                  <td>{formatSAR(r.amount)}</td>
                  <td>{r.isTest && r.fee === 0 ? <span className="text-xs text-muted">لا رسوم في الاختبار</span> : formatSAR(r.fee)}</td>
                  <td className="space-x-1 space-x-reverse">
                    <Badge tone={STATUS[r.status]?.tone ?? "gray"}>{STATUS[r.status]?.label ?? r.status}</Badge>
                    {r.note && (r.gateway === "bank_transfer"
                      ? <span className="text-xs text-danger">رُفض: {r.note}</span>
                      : <Badge tone="red">لا يطابق البوابة</Badge>)}
                    {r.isTest && <Badge tone="gray">تجريبي</Badge>}
                  </td>
                  <td className="text-xs text-muted">{time.format(new Date(r.at))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
