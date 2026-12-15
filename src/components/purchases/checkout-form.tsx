"use client";
import { useActionState, useRef, useState, useTransition } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSAR } from "@/lib/money";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHOD_OWNER_HINT, type PaymentMethod } from "@/lib/purchases/payments";
import { REASON_LABEL, type PlaceState, type Quote, type QuoteArgs, type QuoteResult } from "@/lib/purchases/checkout";
import type { PartnerCity } from "@/lib/partners/catalogue";

export type CheckoutProduct = {
  id: string; name: string; minQty: number; warranty: string | null; saleTerms: string | null; returnPolicy: string | null;
  variants: { id: string; name: string }[]; city: PartnerCity; supplierName: string;
};
type Selection = Omit<QuoteArgs, "product" | "city">;
type Props = {
  product: CheckoutProduct; initial: Selection; quote: Quote;
  getQuote: (a: QuoteArgs) => Promise<QuoteResult>; action: (prev: PlaceState, fd: FormData) => Promise<PlaceState>;
};

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${strong ? "border-t border-line pt-3 text-base font-bold text-ink" : "text-sm"}`}>
      <dt className={strong ? "" : "text-muted"}>{label}</dt><dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** «اشترِ المنتج»: the owner's choices, the database's price for them, and the order. */
export function CheckoutForm({ product, initial, quote: first, getQuote, action }: Props) {
  const [sel, setSel] = useState<Selection>(initial);
  const [quote, setQuote] = useState<Quote>(first);
  const [error, setError] = useState<string | null>(null);
  const [quoting, startQuote] = useTransition();
  const seq = useRef(0);
  const [state, formAction, placing] = useActionState<PlaceState, FormData>(action, { ok: false });
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.quote) { setQuote(state.quote); setError(null); }
  }

  const change = (patch: Partial<Selection>) => {
    const next = { ...sel, ...patch };
    setSel(next);
    const n = ++seq.current;
    startQuote(async () => {
      const r = await getQuote({ product: product.id, city: product.city.id, ...next });
      if (n !== seq.current) return;
      if (r.ok) { setQuote(r.quote); setError(null); } else setError(r.message);
    });
  };
  const c = product.city;
  const methods = quote.methods.length ? quote.methods : [sel.method];
  return (
    <form action={formAction} className="grid gap-6 lg:grid-cols-[1fr_22rem]" noValidate>
      <input type="hidden" name="product" value={product.id} />
      <input type="hidden" name="city" value={c.id} />
      <input type="hidden" name="variant" value={sel.variant ?? ""} />
      <input type="hidden" name="method" value={sel.method} />
      <input type="hidden" name="delivery" value={sel.delivery ? "on" : ""} />
      <input type="hidden" name="installation" value={sel.installation ? "on" : ""} />
      <input type="hidden" name="expected_total" value={quote.total} />
      <input type="hidden" name="expected_deposit" value={quote.depositAmount ?? ""} />
      <div className="space-y-5">
        {product.variants.length > 0 && (
          <div>
            <Label htmlFor="co-variant" required>النوع</Label>
            <select id="co-variant" className="mt-1 w-full rounded-control border border-line bg-white px-3 py-2.5 text-sm"
              value={sel.variant ?? ""} onChange={(e) => change({ variant: e.target.value || null })}>
              {product.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
        )}
        <div className="max-w-40">
          <Label htmlFor="co-qty" required>الكمية</Label>
          <Input id="co-qty" name="quantity" type="number" inputMode="numeric" min={product.minQty} max={10000} dir="ltr" className="text-end"
            value={sel.quantity} onChange={(e) => change({ quantity: Number.parseInt(e.target.value, 10) || 0 })} />
          {product.minQty > 1 && <p className="mt-1.5 text-xs text-muted">أقل كمية للطلب {product.minQty}</p>}
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">التوصيل والتركيب في {c.name}</legend>
          {c.deliveryAvailable && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sel.delivery} onChange={(e) => change({ delivery: e.target.checked })} className="size-4 accent-[var(--color-jolt)]" />
              توصيل إلى {c.name}
            </label>
          )}
          {c.installationAvailable && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sel.installation} onChange={(e) => change({ installation: e.target.checked })} className="size-4 accent-[var(--color-jolt)]" />
              تركيب المنتج
            </label>
          )}
        </fieldset>
        <div>
          <Label htmlFor="co-address" required>عنوان التوصيل أو الشاليه</Label>
          <Textarea id="co-address" name="address" rows={2} maxLength={300} placeholder="الحي، الشارع، أقرب معلم" />
        </div>
        <div>
          <Label htmlFor="co-note">ملاحظة للمورد (اختياري)</Label>
          <Textarea id="co-note" name="note" rows={2} maxLength={500} />
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">طريقة الدفع</legend>
          {methods.map((m: PaymentMethod) => (
            <label key={m} className="flex cursor-pointer items-start gap-3 rounded-control border border-line bg-white p-3 has-[:checked]:border-jolt has-[:checked]:bg-jolt-50/40">
              <input type="radio" name="method_choice" value={m} checked={sel.method === m} onChange={() => change({ method: m })}
                aria-label={PAYMENT_METHOD_LABEL[m]} className="mt-1 size-4 accent-[var(--color-jolt)]" />
              <span><span className="block text-sm font-semibold text-ink">{PAYMENT_METHOD_LABEL[m]}</span>
                <span className="block text-xs text-muted">{PAYMENT_METHOD_OWNER_HINT[m]}</span></span>
            </label>
          ))}
          <p className="flex items-start gap-2 text-xs text-muted"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            تدفع إلى {product.supplierName} مباشرة؛ Jolt لا تستلم أي مبالغ. تظهر لك بيانات الدفع بعد تأكيد الطلب.</p>
        </fieldset>
        <section className="space-y-2 text-sm">
          <p><span className="text-muted">الضمان: </span>{product.warranty ?? "—"}</p>
          {product.saleTerms && <details><summary className="cursor-pointer font-semibold text-ink">شروط البيع</summary><p className="mt-1 whitespace-pre-line leading-7">{product.saleTerms}</p></details>}
          {product.returnPolicy && <details><summary className="cursor-pointer font-semibold text-ink">الاسترجاع والاستبدال</summary><p className="mt-1 whitespace-pre-line leading-7">{product.returnPolicy}</p></details>}
        </section>
      </div>
      <section aria-label="ملخص الطلب" aria-busy={quoting} className="h-fit space-y-3 rounded-card border border-line bg-white p-4 shadow-soft lg:sticky lg:top-4">
        <h2 className="font-bold text-ink">ملخص الطلب</h2>
        <dl className={quoting ? "opacity-60" : undefined}>
          <Line label="المنتجات" value={formatSAR(quote.itemsTotal)} />
          {quote.discountTotal > 0 && <Line label="الخصم" value={`− ${formatSAR(quote.discountTotal)}`} />}
          {sel.delivery && <Line label="التوصيل" value={quote.deliveryFee ? formatSAR(quote.deliveryFee) : "مجاني"} />}
          {sel.installation && <Line label="التركيب" value={quote.installationFee ? formatSAR(quote.installationFee) : "مجاني"} />}
          {quote.vatRate > 0 && <Line label={`ضريبة القيمة المضافة ${quote.vatRate}%`} value={formatSAR(quote.vatAmount)} />}
          <Line label="الإجمالي" value={formatSAR(quote.total)} strong />
          {quote.depositAmount !== null && (
            <>
              <Line label={`العربون (${quote.depositPct}%)`} value={formatSAR(quote.depositAmount)} />
              <Line label="المتبقي عند الاستلام" value={formatSAR(quote.dueOnDelivery)} />
            </>
          )}
          {sel.method === "cash_on_delivery" && <Line label="يُدفع عند الاستلام" value={formatSAR(quote.dueOnDelivery)} />}
        </dl>
        {quote.etaFrom && <p className="text-xs text-muted">التسليم المتوقع بين {quote.etaFrom} و {quote.etaTo}</p>}
        {quote.needsConfirmation && (
          <div className="rounded-control bg-warning-50 p-3 text-sm">
            <p className="font-semibold text-ink">يحتاج تأكيد المورد</p>
            <ul className="mt-1 list-disc ps-5 text-xs leading-6">{quote.reasons.map((r) => <li key={r}>{REASON_LABEL[r]}</li>)}</ul>
            <p className="mt-1 text-xs text-muted">لن يُطلب منك الدفع قبل تأكيد المورد، وأي تغيير في السعر يحتاج موافقتك.</p>
          </div>
        )}
        {error && <FieldError>{error}</FieldError>}
        {!state.ok && state.message && !error && <FieldError>{state.message}</FieldError>}
        <Button type="submit" size="lg" className="w-full" loading={placing} disabled={!!error || quoting}>تأكيد الطلب</Button>
        <p className="text-xs text-muted">تأكيد الطلب لا يعني الدفع؛ تدفع للمورد بعد تأكيده.</p>
      </section>
    </form>
  );
}
