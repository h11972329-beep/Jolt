import { MessageSquareDashed } from "lucide-react";

export type OutboxRow = { id: string; type: string; phone: string; payload: Record<string, unknown>; status: string; createdAt: string };

const TYPE: Record<string, string> = {
  otp: "رمز تحقق", booking_received: "استلام طلب", booking_confirmed: "تأكيد", booking_rejected: "رفض",
  booking_cancelled: "إلغاء", booking_expired: "انتهاء المهلة",
};
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** Guest messages recorded while no SMS/WhatsApp provider is connected. OTP codes show only in development. */
export function OutboxCard({ rows, showCodes }: { rows: OutboxRow[]; showCodes: boolean }) {
  return (
    <section aria-labelledby="outbox-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="outbox-h" className="flex items-center gap-2 font-bold text-ink"><MessageSquareDashed className="size-5 text-jolt" aria-hidden /> رسائل بانتظار مزود الإرسال</h2>
      <p className="mt-1 text-sm text-muted">لم يُربط مزود رسائل بعد، الرسائل محفوظة هنا.</p>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted">لا رسائل معلّقة</p>
      ) : (
        <ul className="mt-3 divide-y divide-line/70 text-sm">
          {rows.map((r) => {
            const detail = r.type === "otp"
              ? (showCodes ? String(r.payload.code ?? "") : "••••••")
              : String(r.payload.reference ?? "");
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="font-semibold text-ink">{TYPE[r.type] ?? r.type}</span>
                <span dir="ltr" className="text-muted">{r.phone}</span>
                <span dir="ltr" className="font-mono text-ink">{detail}</span>
                <span className="text-xs text-muted">{time.format(new Date(r.createdAt))}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
