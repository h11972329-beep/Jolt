import { Send } from "lucide-react";
import { notificationText } from "@/lib/notifications/templates";

export type OutboxRow = {
  id: string; type: string; channel: string; recipient: string; payload: Record<string, unknown>;
  status: string; error: string | null; createdAt: string;
};
export type OutboxCounts = Record<"queued" | "sending" | "sent" | "skipped" | "failed", number>;

const COUNTS: [keyof OutboxCounts, string][] = [
  ["queued", "بالانتظار"], ["sent", "أُرسلت"], ["skipped", "متوقفة لعدم وجود مزود"], ["failed", "فشلت"],
];
const CHANNEL: Record<string, string> = { email: "بريد", sms: "SMS", whatsapp: "واتساب", push: "تنبيه" };
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** Messages to people outside the app: how many went out, and which are waiting or stuck and why. OTP codes show only in development. */
export function OutboxCard({ rows, counts, showCodes }: { rows: OutboxRow[]; counts: OutboxCounts; showCodes: boolean }) {
  return (
    <section aria-labelledby="outbox-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="outbox-h" className="flex items-center gap-2 font-bold text-ink"><Send className="size-5 text-jolt" aria-hidden /> صندوق الإرسال</h2>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {COUNTS.map(([k, label]) => (
          <div key={k} className="rounded-control bg-canvas px-3 py-2">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-lg font-bold text-ink">{counts[k] + (k === "queued" ? counts.sending : 0)}</dd>
          </div>
        ))}
      </dl>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted">لا رسائل معلّقة</p>
      ) : (
        <ul className="mt-3 divide-y divide-line/70 text-sm">
          {rows.map((r) => {
            const detail = r.type === "otp" ? (showCodes ? String(r.payload.code ?? "") : "••••••") : String(r.payload.reference ?? "");
            return (
              <li key={r.id} className="space-y-1 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{notificationText(r.type, r.payload).title}</span>
                  <span className="text-xs text-muted">{CHANNEL[r.channel] ?? r.channel} · {time.format(new Date(r.createdAt))}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span dir="ltr" className="text-muted">{r.recipient}</span>
                  {detail && <span dir="ltr" className="font-mono text-ink">{detail}</span>}
                </div>
                {r.error && <p className={r.status === "failed" ? "text-xs text-danger" : "text-xs text-muted"}>{r.error}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
