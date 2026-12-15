"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supplierActions, type OrderView } from "@/lib/purchases/orders";
import { SUPPLIER_STEP_LABEL } from "@/lib/purchases/supplier";
import { OrderButton, ReasonDialog, useOrderAction, type OrderAction } from "./order-action";

type Actions = { confirm: OrderAction; payment: OrderAction; advance: OrderAction; cancel: OrderAction };
const riyals = (h: number) => String(h / 100);

/** Price, fees or dates changed before confirming; the owner must accept them before paying. */
function ChangeForm({ view: v, action, onClose }: { view: OrderView; action: OrderAction; onClose: () => void }) {
  const { state, run, pending } = useOrderAction(action, onClose);
  return (
    <form action={run} className="space-y-3 rounded-control border border-line p-3">
      <input type="hidden" name="order" value={v.id} />
      {v.quoteId ? <p className="text-xs text-muted">السعر ثابت بعرض السعر الملزم؛ يمكنك تعديل موعد التسليم فقط.</p> : (
      <div className="grid gap-3 sm:grid-cols-3">
        <div><Label htmlFor="ch-unit">سعر القطعة (ر.س)</Label>
          <Input id="ch-unit" name="unit_price" inputMode="decimal" dir="ltr" className="text-end" defaultValue={riyals(v.unitPrice)} /></div>
        {v.withDelivery && <div><Label htmlFor="ch-dfee">رسوم التوصيل (ر.س)</Label>
          <Input id="ch-dfee" name="delivery_fee" inputMode="decimal" dir="ltr" className="text-end" defaultValue={riyals(v.deliveryFee)} /></div>}
        {v.withInstallation && <div><Label htmlFor="ch-ifee">رسوم التركيب (ر.س)</Label>
          <Input id="ch-ifee" name="installation_fee" inputMode="decimal" dir="ltr" className="text-end" defaultValue={riyals(v.installationFee)} /></div>}
      </div>)}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label htmlFor="ch-from">التسليم من</Label><Input id="ch-from" name="eta_from" type="date" defaultValue={v.etaFrom ?? ""} /></div>
        <div><Label htmlFor="ch-to">إلى</Label><Input id="ch-to" name="eta_to" type="date" defaultValue={v.etaTo ?? ""} /></div>
      </div>
      <div><Label htmlFor="ch-note">سبب التعديل للمالك</Label><Textarea id="ch-note" name="note" rows={2} maxLength={500} /></div>
      <p className="text-xs text-muted">يُعاد حساب الإجمالي والضريبة في قاعدة البيانات، ولا يدفع المالك قبل موافقته على التعديل.</p>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <div className="flex gap-2">
        <Button type="submit" loading={pending}>إرسال التعديل للمالك</Button>
        <Button type="button" variant="ghost" onClick={onClose}>تراجع</Button>
      </div>
    </form>
  );
}

/** What the supplier does next: confirm (or change first), record the payment, move the order on, cancel or record a return. */
export function SupplierOrderActions({ view: v, actions }: { view: OrderView; actions: Actions }) {
  const a = supplierActions(v);
  const [changing, setChanging] = useState(false);
  const waitingOwner = v.status === "awaiting_supplier" && v.needsOwnerApproval;
  if (!a.confirm && !a.confirmPayment && !a.advance.length && !a.cancel.length && !waitingOwner) return null;
  const depositNow = v.status === "awaiting_payment" && v.paymentMethod === "deposit";
  return (
    <section aria-label="الخطوة التالية" className="space-y-4 rounded-card border border-jolt/30 bg-white p-4">
      {waitingOwner && <p role="status" className="rounded-control bg-warning-50 p-3 text-sm">أرسلت تعديلاً، بانتظار موافقة المالك قبل الدفع.</p>}
      {a.confirm && (
        <div className="space-y-3">
          <p className="text-sm">راجع التوفر والسعر، ثم أكّد الطلب كما هو أو عدّله.</p>
          <div className="flex flex-wrap gap-2">
            <OrderButton action={actions.confirm} order={v.id} label="تأكيد الطلب" />
            {!changing && <Button type="button" variant="outline" onClick={() => setChanging(true)}>{v.quoteId ? "تعديل موعد التسليم" : "تعديل السعر أو الرسوم"}</Button>}
          </div>
          {changing && <ChangeForm view={v} action={actions.confirm} onClose={() => setChanging(false)} />}
        </div>
      )}
      {a.confirmPayment && (
        <div className="space-y-2">
          <p className="text-sm">{v.paymentState === "proof_sent" ? "أبلغ المالك بالدفع. تحقق من وصول المبلغ إلى حسابك ثم أكّد." : "أكّد فقط بعد وصول المبلغ إليك فعلاً."}</p>
          <OrderButton action={actions.payment} order={v.id} label={depositNow ? "تأكيد استلام العربون" : "تأكيد استلام المبلغ"} />
        </div>
      )}
      {a.advance.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">تحديث حالة الطلب</p>
          <div className="flex flex-wrap gap-2">
            {a.advance.map((to, i) => (
              <OrderButton key={to} action={actions.advance} order={v.id} fields={{ to }} label={SUPPLIER_STEP_LABEL[to] ?? to} variant={i === 0 ? "primary" : "outline"} />
            ))}
          </div>
        </div>
      )}
      {a.cancel.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {a.cancel.includes("cancelled") && (
            <ReasonDialog action={actions.cancel} order={v.id} kind="cancelled" label="إلغاء الطلب" title={`إلغاء الطلب ${v.reference}`} confirm="تأكيد الإلغاء"
              description={v.paymentState === "unpaid" ? "يُبلّغ المالك بالإلغاء وسببه." : "استلمت مبلغاً لهذا الطلب: أعده للمالك مباشرة؛ Jolt لا تحوّل أي مبالغ."} />
          )}
          {a.cancel.includes("returned") && (
            <ReasonDialog action={actions.cancel} order={v.id} kind="returned" label="تسجيل إرجاع" title={`إرجاع الطلب ${v.reference}`} confirm="تسجيل الإرجاع"
              description="سجّل الإرجاع بعد الاتفاق مع المالك وإعادة المبلغ له مباشرة." />
          )}
        </div>
      )}
    </section>
  );
}
