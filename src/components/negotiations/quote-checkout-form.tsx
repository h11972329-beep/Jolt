"use client";
import { useActionState, useRef, useState, useTransition } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSAR } from "@/lib/money";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHOD_OWNER_HINT, type PaymentMethod } from "@/lib/purchases/payments";
import type { QuoteTerms, QuoteTermsResult } from "@/lib/negotiations/negotiations";

type State = { ok: boolean; message?: string };
type Props = {
  negotiation: string; quoteId: string; supplierName: string; initial: QuoteTerms;
  getTerms: (quoteId: string, method: string | null) => Promise<QuoteTermsResult>; action: (prev: State, fd: FormData) => Promise<State>;
};

/** Ordering the agreed quote: payment method, address and note; the amounts are the database's and cannot change here. */
export function QuoteCheckoutForm({ negotiation, quoteId, supplierName, initial, getTerms, action }: Props) {
  const [method, setMethod] = useState<PaymentMethod>((initial.methods[0] ?? "bank_transfer") as PaymentMethod);
  const [terms, setTerms] = useState<QuoteTerms>(initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  const seq = useRef(0);
  const [state, formAction, placing] = useActionState<State, FormData>(action, { ok: false });
  const pick = (m: PaymentMethod) => {
    setMethod(m);
    const n = ++seq.current;
    start(async () => {
      const r = await getTerms(quoteId, m);
      if (n !== seq.current) return;
      if (r.ok) { setTerms(r.terms); setError(null); } else setError(r.message);
    });
  };
  return (
    <form id="buy" action={formAction} className="space-y-4 rounded-card border border-line bg-white p-4" noValidate>
      <h2 className="font-bold text-ink">تأكيد الشراء بعرض السعر</h2>
      <input type="hidden" name="quote" value={quoteId} />
      <input type="hidden" name="negotiation" value={negotiation} />
      <input type="hidden" name="method" value={method} />
      <input type="hidden" name="expected_total" value={terms.total} />
      <input type="hidden" name="expected_deposit" value={method === "deposit" ? (terms.depositAmount ?? "") : ""} />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium text-ink">طريقة الدفع</legend>
        {terms.methods.map((m) => (
          <label key={m} className="flex cursor-pointer items-start gap-3 rounded-control border border-line bg-white p-3 has-[:checked]:border-jolt has-[:checked]:bg-jolt-50/40">
            <input type="radio" name="method_choice" value={m} checked={method === m} onChange={() => pick(m as PaymentMethod)}
              aria-label={PAYMENT_METHOD_LABEL[m as PaymentMethod]} className="mt-1 size-4 accent-[var(--color-jolt)]" />
            <span><span className="block text-sm font-semibold text-ink">{PAYMENT_METHOD_LABEL[m as PaymentMethod]}</span>
              <span className="block text-xs text-muted">{PAYMENT_METHOD_OWNER_HINT[m as PaymentMethod]}</span></span>
          </label>
        ))}
      </fieldset>
      <dl aria-busy={loading} className={`text-sm ${loading ? "opacity-60" : ""}`}>
        <div className="flex justify-between py-1 font-bold text-ink"><dt>الإجمالي</dt><dd className="tabular-nums">{formatSAR(terms.total)}</dd></div>
        {method === "deposit" && terms.depositAmount !== null && (
          <>
            <div className="flex justify-between py-1"><dt className="text-muted">العربون ({terms.depositPct}%)</dt><dd className="tabular-nums">{formatSAR(terms.depositAmount)}</dd></div>
            <div className="flex justify-between py-1"><dt className="text-muted">المتبقي عند الاستلام</dt><dd className="tabular-nums">{formatSAR(terms.dueOnDelivery)}</dd></div>
          </>
        )}
        {method === "cash_on_delivery" && <div className="flex justify-between py-1"><dt className="text-muted">يُدفع عند الاستلام</dt><dd className="tabular-nums">{formatSAR(terms.dueOnDelivery)}</dd></div>}
      </dl>
      {terms.etaFrom && <p className="text-xs text-muted">التسليم المتوقع بين {terms.etaFrom} و {terms.etaTo}</p>}
      <div>
        <Label htmlFor={`qc-address-${quoteId}`} required>عنوان التوصيل أو الشاليه</Label>
        <Textarea id={`qc-address-${quoteId}`} name="address" rows={2} maxLength={300} placeholder="الحي، الشارع، أقرب معلم" />
      </div>
      <div>
        <Label htmlFor={`qc-note-${quoteId}`}>ملاحظة للمورد (اختياري)</Label>
        <Textarea id={`qc-note-${quoteId}`} name="note" rows={2} maxLength={500} />
      </div>
      <p className="flex items-start gap-2 text-xs text-muted"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        تدفع إلى {supplierName} مباشرة؛ Jolt لا تستلم أي مبالغ. تظهر لك بيانات الدفع بعد تأكيد الطلب.</p>
      {error && <FieldError>{error}</FieldError>}
      {!state.ok && state.message && !error && <FieldError>{state.message}</FieldError>}
      <Button type="submit" size="lg" loading={placing} disabled={!!error || loading}>تأكيد الطلب</Button>
      <p className="text-xs text-muted">تأكيد الطلب لا يعني الدفع؛ تدفع للمورد بعد تأكيده.</p>
    </form>
  );
}
