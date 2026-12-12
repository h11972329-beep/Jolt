"use client";
import { useActionState, useState } from "react";
import { CheckCircle2, Clock, Copy, Info, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Countdown } from "@/components/orders/countdown";
import { toast } from "@/components/ui/toaster";
import { formatSAR } from "@/lib/money";
import { cn } from "@/lib/cn";
import { paymentLine, type PaymentSummary } from "@/lib/payments/copy";

export type TransferStage = "awaiting_receipt" | "awaiting_owner" | "confirmed" | "expired" | "closed";
export type UploadState = { ok: boolean; message?: string; result?: "received" | "replaced" | "late" };
type Bank = { iban: string; beneficiary: string; bankName: string };
type Props = {
  bank: Bank | null; amount: number; reference: string; stage: TransferStage;
  /** End of the 10-minute hold (awaiting_receipt), or of the hold that passed (expired). */
  holdUntil: string | null;
  /** End of the owner's 25-minute window. */
  respondBy: string | null;
  /** The receipt arrived after the hold. */
  late: boolean;
  payment: PaymentSummary | null;
  upload?: (prev: UploadState, fd: FormData) => Promise<UploadState>;
};

const card = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
const TONE = { ok: "bg-emerald-50 text-emerald-900", wait: "bg-amber-50 text-amber-900", info: "bg-jolt-50 text-ink" } as const;
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";

export function CopyRow({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`تم نسخ ${label}`);
    } catch {
      toast.error("تعذر النسخ");
    }
  }
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <dt className="text-xs text-muted">{label}</dt>
        <dd dir={ltr ? "ltr" : undefined} className={cn("break-all font-semibold text-ink", ltr && "text-end tracking-wide")}>{value}</dd>
      </div>
      <button type="button" onClick={copy} className="shrink-0 rounded-full p-2 text-jolt hover:bg-jolt-50" aria-label={`نسخ ${label}`}>
        <Copy className="size-4" aria-hidden />
      </button>
    </div>
  );
}

export function UploadForm({ upload, hidden = {} }: { upload: NonNullable<Props["upload"]>; hidden?: Record<string, string> }) {
  const [state, action, sending] = useActionState<UploadState, FormData>(upload, { ok: false });
  return (
    <form action={action} className="mt-3 space-y-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="block">
        <span className="mb-1.5 inline-block text-sm font-medium text-ink">إيصال التحويل (صورة أو PDF، حتى 5 ميجابايت)</span>
        <input type="file" name="receipt" accept={ACCEPT} required
          className="block w-full rounded-control border border-line bg-white px-3 py-2 text-sm text-ink file:me-3 file:rounded-control file:border-0 file:bg-jolt-50 file:px-3 file:py-1.5 file:text-jolt" />
      </label>
      <Button type="submit" loading={sending} className="w-full"><Upload aria-hidden /> رفع الإيصال</Button>
      {state.message && (state.ok
        ? <p role="status" className="rounded-control bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{state.message}</p>
        : <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{state.message}</p>)}
    </form>
  );
}

/** A stay paid by bank transfer: Jolt's account and the receipt upload, then the owner's confirmation, then booked. */
export function TransferCard({ bank, amount, reference, stage, holdUntil, respondBy, late, payment, upload }: Props) {
  const [loadedAt] = useState(() => Date.now());
  const line = payment && payment.status !== "receipt_review" ? paymentLine(payment, { bank: true }) : null;
  const holdOpen = !!holdUntil && new Date(holdUntil).getTime() > loadedAt;
  return (
    <section aria-labelledby="transfer-h" className={card}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="transfer-h" className="font-bold text-ink">الدفع بالتحويل البنكي</h2>
        <span className="font-bold text-ink">{formatSAR(amount)}</span>
      </div>

      {stage === "awaiting_receipt" && (
        holdOpen ? (
          <>
            <p className="mt-3 flex items-center justify-between gap-3 rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="font-semibold">حوّل المبلغ ثم ارفع الإيصال</span>
              <Countdown until={holdUntil!} expiredLabel="انتهت المهلة" className="font-bold" />
            </p>
            {bank ? (
              <dl className="mt-2 divide-y divide-line/70 text-sm">
                <CopyRow label="الآيبان" value={bank.iban} ltr />
                <div className="py-2.5"><dt className="text-xs text-muted">اسم المستفيد</dt><dd className="font-semibold text-ink">{bank.beneficiary}</dd></div>
                <div className="py-2.5"><dt className="text-xs text-muted">البنك</dt><dd className="font-semibold text-ink">{bank.bankName}</dd></div>
                <div className="py-2.5"><dt className="text-xs text-muted">المبلغ</dt><dd className="font-semibold text-ink">{formatSAR(amount)}</dd></div>
                <CopyRow label="الرقم المرجعي" value={reference} ltr />
              </dl>
            ) : (
              <p className="mt-3 rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">تعذّر عرض بيانات التحويل الآن، حدّث الصفحة بعد قليل.</p>
            )}
            <p className="mt-1 flex items-start gap-2 text-xs text-muted">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>اكتب الرقم المرجعي في ملاحظة التحويل</span>
            </p>
            {upload && <UploadForm upload={upload} />}
          </>
        ) : (
          <p className="mt-3 rounded-control bg-canvas px-3 py-2 text-sm text-ink">انتهت مهلة رفع الإيصال، وتحررت التواريخ.</p>
        )
      )}

      {stage === "awaiting_owner" && (
        <div className="mt-3 space-y-2">
          <p className="flex items-center gap-2 rounded-control bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900">
            <CheckCircle2 className="size-4" aria-hidden /> تم استلام طلب الحجز
          </p>
          <div className="rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="flex items-center justify-between gap-3 font-semibold">
              <span className="flex items-center gap-2"><Clock className="size-4" aria-hidden /> بانتظار تأكيد المالك</span>
              {respondBy && <Countdown until={respondBy} expiredLabel="يتأكد الآن" className="font-bold" />}
            </p>
            <p className="mt-1">يرد المالك خلال دقائق، وإن لم يرد يتأكد حجزك تلقائياً</p>
          </div>
        </div>
      )}

      {stage === "confirmed" && (
        <p className="mt-3 flex items-center gap-2 rounded-control bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900">
          <CheckCircle2 className="size-4" aria-hidden /> تم الحجز
        </p>
      )}

      {stage === "expired" && (
        late ? (
          <p className="mt-3 rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">وصل إيصالك بعد انتهاء المهلة. سنتحقق من التحويل ونعيد لك المبلغ كاملاً.</p>
        ) : upload ? (
          <div className="mt-3">
            <p className="rounded-control bg-canvas px-3 py-2 text-sm text-ink">حوّلت بعد انتهاء المهلة؟ ارفع الإيصال لنعيد لك المبلغ.</p>
            <UploadForm upload={upload} />
          </div>
        ) : (
          <p className="mt-3 rounded-control bg-canvas px-3 py-2 text-sm text-ink">انتهت مهلة الدفع، وتحررت التواريخ.</p>
        )
      )}

      {line && (
        <div className={cn("mt-3 rounded-control px-3 py-2 text-sm", TONE[line.tone])}>
          <p className="font-semibold">{line.title}</p>
          {line.body && <p className="mt-1">{line.body}</p>}
        </div>
      )}
      {stage !== "awaiting_receipt" && <p className="mt-2 text-xs text-muted">الرقم المرجعي للتحويل: <span dir="ltr">{reference}</span></p>}
    </section>
  );
}
