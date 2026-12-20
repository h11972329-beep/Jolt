"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";

export type PaySettingsInitial = {
  cash: boolean; deposit: boolean; transfer: boolean; percent: number; iban: string; beneficiary: string; bank: string; platform: boolean;
  licensed: boolean; onlineOn: boolean;
};

const box = "rounded-card border border-line/70 bg-white p-4 shadow-soft";

/** How guests pay for this chalet. Transfers (whole amount or deposit) go straight to the owner's account; Jolt never holds them. */
export function PaySettingsForm({ initial, action }: { initial: PaySettingsInitial; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  const [deposit, setDeposit] = useState(initial.deposit);
  const [transfer, setTransfer] = useState(initial.transfer);
  const account = deposit || transfer;
  return (
    <form action={run} className="space-y-4">
      <label className={`${box} flex items-start gap-3`}>
        <input type="checkbox" name="cash" defaultChecked={initial.cash} className="mt-1" />
        <span><span className="block font-semibold text-ink">الدفع عند الوصول</span>
          <span className="block text-sm text-muted">يرسل الضيف طلب الحجز، وتقبله أنت، ويدفع لك المبلغ كاملاً عند الوصول.</span></span>
      </label>

      <label className={`${box} flex items-start gap-3`}>
        <input type="checkbox" name="transfer" checked={transfer} onChange={(e) => setTransfer(e.target.checked)} className="mt-1" />
        <span><span className="block font-semibold text-ink">تحويل المبلغ كاملاً إلى حسابك</span>
          <span className="block text-sm text-muted">يحوّل الضيف مبلغ الحجز كاملاً إلى آيبانك ويرفع الإيصال خلال ساعتين، فيتأكد الحجز تلقائياً ويصلك إشعار. تحقّق من وصول المبلغ، وإن لم يصل ألغِ الحجز أو راسل الضيف بالواتساب.</span></span>
      </label>

      <div className={`${box} space-y-3`}>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="deposit" checked={deposit} onChange={(e) => setDeposit(e.target.checked)} className="mt-1" />
          <span><span className="block font-semibold text-ink">عربون بالتحويل إلى حسابك</span>
            <span className="block text-sm text-muted">يحوّل الضيف العربون إلى آيبانك ويرفع الإيصال خلال ساعتين، فيتأكد الحجز تلقائياً ويصلك إشعار. الباقي عند الوصول.</span></span>
        </label>
        {deposit ? (
          <div>
            <Label htmlFor="pay-percent">نسبة العربون من مبلغ الحجز (٪)</Label>
            <Input id="pay-percent" name="percent" inputMode="numeric" dir="ltr" defaultValue={String(initial.percent)} />
          </div>
        ) : <input type="hidden" name="percent" value={initial.percent} />}
      </div>

      <div className={`${box} space-y-3`}>
        <p className="font-semibold text-ink">حسابك البنكي للتحويل</p>
        {account ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pay-iban">الآيبان</Label>
              <Input id="pay-iban" name="iban" dir="ltr" placeholder="SA00 0000 0000 0000 0000 0000" defaultValue={initial.iban} />
            </div>
            <div>
              <Label htmlFor="pay-ben">اسم المستفيد</Label>
              <Input id="pay-ben" name="beneficiary" defaultValue={initial.beneficiary} maxLength={80} />
            </div>
            <div>
              <Label htmlFor="pay-bank">اسم البنك</Label>
              <Input id="pay-bank" name="bank" defaultValue={initial.bank} maxLength={60} />
            </div>
          </div>
        ) : null}
        {!account && (
          <>
            <p className="text-sm text-muted">يُطلب عند تفعيل التحويل الكامل أو العربون. المبلغ لا يمر عبر Jolt.</p>
            <input type="hidden" name="iban" value={initial.iban} />
            <input type="hidden" name="beneficiary" value={initial.beneficiary} />
            <input type="hidden" name="bank" value={initial.bank} />
          </>
        )}
      </div>

      <label className={`${box} flex items-start gap-3 ${initial.licensed ? "" : "opacity-60"}`}>
        <input type="checkbox" name="platform" defaultChecked={initial.platform} disabled={!initial.licensed} className="mt-1" />
        <span><span className="block font-semibold text-ink">الدفع عبر المنصة (مدى و Apple Pay)</span>
          <span className="block text-sm text-muted">
            {!initial.licensed
              ? "متاح للشاليهات المرخّصة بعد اعتماد الترخيص من Jolt."
              : initial.onlineOn
                ? "يدفع الضيف إلكترونياً عند الحجز، وتصلك مستحقاتك من Jolt."
                : "يُفعَّل للضيوف عند تشغيل Jolt للدفع الإلكتروني، وحتى ذلك الحين تعمل الطرق الأخرى."}
          </span></span>
      </label>

      <Button type="submit" loading={pending}>حفظ طرق الدفع</Button>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}
