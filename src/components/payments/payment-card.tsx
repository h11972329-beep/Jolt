"use client";
import { useActionState, useState } from "react";
import { CheckCircle2, CreditCard, Info, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Countdown } from "@/components/orders/countdown";
import { formatSAR } from "@/lib/money";
import { cn } from "@/lib/cn";
import { paymentLine, type PaymentSummary } from "@/lib/payments/copy";

export type PayState = { ok: boolean; message?: string };
type Props = {
  amount: number;
  payment: PaymentSummary | null;
  /** Set while the booking or order waits for payment: the end of its hold. */
  holdUntil: string | null;
  pay?: (prev: PayState, fd: FormData) => Promise<PayState>;
};

const card = "rounded-card border border-line/70 bg-white p-5 shadow-soft";
const TONE = { ok: "bg-emerald-50 text-emerald-900", wait: "bg-amber-50 text-amber-900", info: "bg-jolt-50 text-ink" } as const;
const noop = async (s: PayState) => s;

/** The payment of a booking or order: pay within the hold, or what became of the money. */
export function PaymentCard({ amount, payment, holdUntil, pay }: Props) {
  const [state, action, paying] = useActionState<PayState, FormData>(pay ?? noop, { ok: false });
  const line = payment ? paymentLine(payment) : null;
  const waiting = !!holdUntil && (!payment || payment.status === "initiated" || payment.status === "failed");
  const [loadedAt] = useState(() => Date.now());
  const open = waiting && new Date(holdUntil!).getTime() > loadedAt;

  return (
    <section aria-labelledby="pay-h" className={card}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="pay-h" className="font-bold text-ink">الدفع</h2>
        <span className="font-bold text-ink">{formatSAR(amount)}</span>
      </div>
      {waiting && open && pay && (
        <form action={action} className="mt-3 space-y-3">
          <p className="flex items-center justify-between rounded-control bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span>ادفع لتثبيت طلبك قبل انتهاء المهلة</span>
            <Countdown until={holdUntil!} expiredLabel="انتهت المهلة" className="font-bold" />
          </p>
          <Button type="submit" loading={paying} className="w-full"><CreditCard aria-hidden /> ادفع الآن</Button>
          <p className="flex items-start gap-2 text-xs text-muted">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            تدفع في صفحة ميسّر الآمنة (مدى، فيزا، ماستركارد، Apple Pay)، ولا نحفظ بيانات بطاقتك.
          </p>
          {state.message && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{state.message}</p>}
        </form>
      )}
      {waiting && !open && (
        <p className="mt-3 rounded-control bg-canvas px-3 py-2 text-sm text-ink">
          {payment?.status === "initiated"
            ? "انتهت مهلة الدفع. إن كان قد خُصم منك مبلغ فسيُعاد تلقائياً إلى وسيلة الدفع نفسها."
            : "انتهت مهلة الدفع، ولم يُخصم منك شيء."}
        </p>
      )}
      {line && (
        <div className={cn("mt-3 rounded-control px-3 py-2 text-sm", TONE[line.tone])}>
          <p className="flex items-center gap-2 font-semibold">
            {line.tone === "ok" ? <CheckCircle2 className="size-4" aria-hidden /> : <Undo2 className="size-4" aria-hidden />}
            {line.title}
          </p>
          {line.body && <p className="mt-1">{line.body}</p>}
          <p className="mt-1 text-xs opacity-80">مرجع الدفع: <span dir="ltr">{payment!.reference}</span></p>
        </div>
      )}
    </section>
  );
}
