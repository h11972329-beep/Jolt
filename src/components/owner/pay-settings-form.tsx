"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";

export type PaySettingsInitial = {
  cash: boolean; deposit: boolean; percent: number; iban: string; beneficiary: string; bank: string; platform: boolean;
  licensed: boolean; onlineOn: boolean;
};

const box = "rounded-card border border-line/70 bg-white p-4 shadow-soft";

/** How guests pay for this chalet. A deposit goes straight to the owner's account; Jolt never holds it. */
export function PaySettingsForm({ initial, action }: { initial: PaySettingsInitial; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  const [deposit, setDeposit] = useState(initial.deposit);
  return (
    <form action={run} className="space-y-4">
      <label className={`${box} flex items-start gap-3`}>
        <input type="checkbox" name="cash" defaultChecked={initial.cash} className="mt-1" />
        <span><span className="block font-semibold text-ink">الدفع عند الوصول</span>
          <span className="block text-sm text-muted">يرسل الضيف طلب الحجز، وتقبله أنت، ويدفع لك المبلغ عند الوصول.</span></span>
      </label>

      <div className={`${box} space-y-3`}>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="deposit" checked={deposit} onChange={(e) => setDeposit(e.target.checked)} className="mt-1" />
          <span><span className="block font-semibold text-ink">عربون بالتحويل إلى حسابك</span>
            <span className="block text-sm text-muted">يحوّل الضيف العربون إلى آيبانك ويرفع صورة الإيصال خلال ساعتين، ثم تراجعه وتقبل الحجز. الباقي عند الوصول. المبلغ لا يمر عبر Jolt.</span></span>
        </label>
        {deposit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pay-percent">نسبة العربون من مبلغ الحجز (٪)</Label>
              <Input id="pay-percent" name="percent" inputMode="numeric" dir="ltr" defaultValue={String(initial.percent)} />
            </div>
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
        )}
        {!deposit && (
          <>
            <input type="hidden" name="percent" value={initial.percent} />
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
