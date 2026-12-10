"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { RefundIbanState } from "@/lib/payments/refund-iban";

type Props = { save: (prev: RefundIbanState, fd: FormData) => Promise<RefundIbanState>; initial?: RefundIbanState };

/** Where a bank-transfer refund goes: the guest's own IBAN and the name on the account. */
export function RefundIbanForm({ save, initial = { ok: false } }: Props) {
  const [state, action, saving] = useActionState<RefundIbanState, FormData>(save, initial);
  return (
    <section aria-labelledby="refund-iban-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 id="refund-iban-h" className="font-bold text-ink">أدخل آيبانك لاسترداد المبلغ</h2>
      {state.ok ? (
        <p role="status" className="mt-3 rounded-control bg-emerald-50 px-3 py-2 text-sm text-emerald-900">سيُحوَّل المبلغ إلى حسابك خلال أيام العمل.</p>
      ) : (
        <form action={action} className="mt-3 space-y-3">
          <div>
            <Label htmlFor="refund-iban">الآيبان</Label>
            <Input id="refund-iban" name="iban" dir="ltr" inputMode="text" autoComplete="off" placeholder="SA00 0000 0000 0000 0000 0000"
              required error={state.errors?.iban} />
          </div>
          <div>
            <Label htmlFor="refund-name">الاسم كما في البنك</Label>
            <Input id="refund-name" name="name" required maxLength={120} error={state.errors?.name} />
          </div>
          <Button type="submit" loading={saving} className="w-full">حفظ الآيبان</Button>
          {state.message && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{state.message}</p>}
        </form>
      )}
    </section>
  );
}
