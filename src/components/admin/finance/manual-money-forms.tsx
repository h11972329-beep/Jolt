import { Button } from "@/components/ui/button";
import { ActForm, smallInput, type Act } from "./act-form";

/** Money that moved outside the gateway: a guest's bank transfer for a booking, and a provider settling what they owe
 *  from cash orders. Both need the bank's reference. */
export function ManualMoneyForms({ providers, recordPayment, recordReceivable }: {
  providers: { id: string; name: string; owed: number }[]; recordPayment: Act; recordReceivable: Act;
}) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-2">
        <h3 className="font-semibold text-ink">دفعة يدوية لحجز</h3>
        <ActForm action={recordPayment} hidden={{}}>
          <label className="sr-only" htmlFor="mp-booking">مرجع الحجز</label>
          <input id="mp-booking" name="booking" required dir="ltr" placeholder="مرجع الحجز" className={smallInput} />
          <label className="sr-only" htmlFor="mp-ref">مرجع التحويل البنكي</label>
          <input id="mp-ref" name="reference" required dir="ltr" placeholder="مرجع التحويل" className={smallInput} />
          <Button size="sm">تسجيل الدفعة</Button>
        </ActForm>
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold text-ink">سداد مستحقات مزود (طلبات نقدية)</h3>
        {providers.length === 0 ? <p className="text-sm text-muted">لا مزودين عليهم مستحقات</p> : (
          <ActForm action={recordReceivable} hidden={{}}>
            <label className="sr-only" htmlFor="rc-provider">المزود</label>
            <select id="rc-provider" name="provider" required className={smallInput}>
              {providers.map((p) => <option key={p.id} value={p.id}>{p.name} · عليه {(p.owed / 100).toLocaleString("en")} ر.س</option>)}
            </select>
            <label className="sr-only" htmlFor="rc-amount">المبلغ (ر.س)</label>
            <input id="rc-amount" name="amount" required inputMode="decimal" dir="ltr" placeholder="المبلغ" className={`${smallInput} w-28`} />
            <label className="sr-only" htmlFor="rc-ref">مرجع التحويل البنكي</label>
            <input id="rc-ref" name="reference" required dir="ltr" placeholder="مرجع التحويل" className={smallInput} />
            <Button size="sm">تسجيل السداد</Button>
          </ActForm>
        )}
      </div>
    </div>
  );
}
