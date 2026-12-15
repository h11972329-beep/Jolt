"use client";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatSAR } from "@/lib/money";
import { formatIban } from "@/lib/purchases/payments";
import { ownerActions, type OrderView } from "@/lib/purchases/orders";
import { checkReceipt, RECEIPT_ACCEPT, RECEIPT_BUCKET } from "@/lib/purchases/receipts";
import { prepareReceiptUpload } from "@/lib/purchases/actions";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { OrderButton, ReasonDialog, useOrderAction, type OrderAction } from "./order-action";

type Actions = { report: OrderAction; accept: OrderAction; confirm: OrderAction; cancel: OrderAction };
const UPLOAD_FAILED = "تعذّر رفع الإيصال، حاول مرة أخرى";

/** «دفعت»: uploads the receipt straight to storage through a signed link, then reports the payment. */
function ReportForm({ view: v, action, required }: { view: OrderView; action: OrderAction; required: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const wrapped: OrderAction = async (prev, fd) => {
    if (required && !file) return { ok: false, message: "أرفق إيصال التحويل" };
    if (file) {
      const bad = checkReceipt(file);
      if (bad) return { ok: false, message: bad };
      const ready = await prepareReceiptUpload(v.id, { type: file.type, size: file.size });
      if (!ready.ok) return ready;
      try {
        const { error } = await createBrowserSupabase().storage.from(RECEIPT_BUCKET).uploadToSignedUrl(ready.path, ready.token, file, { contentType: file.type });
        if (error) return { ok: false, message: UPLOAD_FAILED };
      } catch {
        return { ok: false, message: UPLOAD_FAILED };
      }
      fd.set("path", ready.path);
    }
    const r = await action(prev, fd);
    if (r.ok) setFile(null);
    return r;
  };
  const { state, run, pending } = useOrderAction(wrapped);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="order" value={v.id} />
      <div>
        <Label htmlFor={`receipt-${v.id}`} required={required}>{required ? "إيصال التحويل" : "إيصال الدفع (اختياري)"}</Label>
        <input id={`receipt-${v.id}`} type="file" accept={RECEIPT_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="mt-1 block w-full text-sm file:me-3 file:rounded-control file:border-0 file:bg-jolt-50 file:px-3 file:py-2 file:font-semibold file:text-jolt" />
        <p className="mt-1 text-xs text-muted">صورة أو PDF حتى 5 ميجابايت.</p>
      </div>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" loading={pending}>{required ? "إرسال الإيصال" : "دفعت"}</Button>
    </form>
  );
}

/** What the owner does next: accept a change, pay the supplier directly, confirm receipt, or cancel. */
export function PaymentPanel({ view: v, actions }: { view: OrderView; actions: Actions }) {
  const a = ownerActions(v);
  const deposit = v.paymentMethod === "deposit";
  const amount = deposit ? (v.depositAmount ?? v.total) : v.total;
  const bank = (v.paymentMethod === "bank_transfer" || deposit) && v.payout.iban;
  const link = (v.paymentMethod === "payment_link" || deposit) && v.payout.paymentLink;
  if (!a.acceptChanges && !a.pay && !a.cancel && !a.confirmReceipt && !a.waitingPayment) return null;
  return (
    <section aria-label="الخطوة التالية" className="space-y-4 rounded-card border border-jolt/30 bg-white p-4">
      {a.acceptChanges && (
        <div className="space-y-2">
          <p className="font-semibold text-ink">عدّل المورد الطلب (السعر أو الرسوم أو موعد التسليم)</p>
          <p className="text-sm">الإجمالي الجديد <span className="font-bold">{formatSAR(v.total)}</span>. راجع التفاصيل والسجل، ثم وافق أو ألغِ الطلب.</p>
          <OrderButton action={actions.accept} order={v.id} label="الموافقة على التعديل" />
        </div>
      )}
      {a.pay && (
        <div className="space-y-3">
          <p className="font-semibold text-ink">{deposit ? "ادفع العربون للمورد" : "ادفع للمورد"}</p>
          <p className="text-sm">المبلغ المطلوب: <span className="font-bold tabular-nums">{formatSAR(amount)}</span>
            {deposit && <span className="text-muted"> — والباقي {formatSAR(v.dueOnDelivery)} عند الاستلام</span>}</p>
          {bank && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-control bg-ink/[0.03] p-3 text-sm">
              <dt className="text-muted">الآيبان</dt><dd dir="ltr" className="text-end font-mono">{formatIban(v.payout.iban!)}</dd>
              <dt className="text-muted">المستفيد</dt><dd>{v.payout.beneficiary}</dd>
              <dt className="text-muted">البنك</dt><dd>{v.payout.bankName}</dd>
            </dl>
          )}
          {link && (
            <a href={v.payout.paymentLink!} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-control bg-jolt px-4 py-2.5 text-sm font-semibold text-white">
              ادفع عبر رابط المورد <ExternalLink className="size-4" aria-hidden />
            </a>
          )}
          <p className="text-xs text-muted">تدفع إلى {v.supplierName} مباشرة؛ Jolt لا تستلم أي مبالغ. اكتب رقم الطلب {v.reference} في وصف التحويل.</p>
          {v.paymentState === "proof_sent" && <p role="status" className="rounded-control bg-warning-50 p-2 text-sm">أبلغت المورد بالدفع، بانتظار تأكيده.</p>}
          <ReportForm view={v} action={actions.report} required={a.receiptRequired && v.paymentState === "unpaid"} />
        </div>
      )}
      {a.waitingPayment && (
        <p role="status" className="rounded-control bg-warning-50 p-3 text-sm">
          بانتظار تأكيد المورد استلام المبلغ{v.dueOnDelivery > 0 ? ` (${formatSAR(v.dueOnDelivery)} عند الاستلام)` : ""}، ثم يمكنك إكمال الطلب.
        </p>
      )}
      {a.confirmReceipt && (
        <div className="space-y-2">
          <p className="text-sm">استلمت الطلب بحالة جيدة؟ أكّد الاستلام لإكماله.</p>
          <OrderButton action={actions.confirm} order={v.id} label="تم الاستلام" />
        </div>
      )}
      {a.cancel && (
        <ReasonDialog action={actions.cancel} order={v.id} kind="cancelled" label="إلغاء الطلب" title={`إلغاء الطلب ${v.reference}`} confirm="تأكيد الإلغاء"
          description="يُبلّغ المورد بالإلغاء وسببه، وتعود الكمية المحجوزة للمخزون." />
      )}
    </section>
  );
}
