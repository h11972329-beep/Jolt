import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatSAR } from "@/lib/money";
import { ActForm, smallInput, type Act } from "./act-form";

export type AdminDispute = { id: string; reference: string; amount: number; notes: string | null; at: string; isTest: boolean };
export type PayablePayment = { id: string; reference: string; amount: number; isTest: boolean };

/** Chargebacks entered by hand: an open dispute freezes the payment's earnings until it is won (released) or lost
 *  (reversed and returned). */
export function DisputesPanel({ open, payable, openDispute, resolve }: {
  open: AdminDispute[]; payable: PayablePayment[]; openDispute: Act; resolve: Act;
}) {
  return (
    <div className="space-y-4">
      {payable.length > 0 && (
        <ActForm action={openDispute} hidden={{}}>
          <label className="sr-only" htmlFor="dispute-payment">الدفعة</label>
          <select id="dispute-payment" name="payment" required className={smallInput}>
            {payable.map((p) => <option key={p.id} value={p.id}>{p.reference} · {formatSAR(p.amount)}{p.isTest ? " (تجريبي)" : ""}</option>)}
          </select>
          <label className="sr-only" htmlFor="dispute-notes">ملاحظات</label>
          <input id="dispute-notes" name="notes" placeholder="ملاحظات" className={smallInput} />
          <Button size="sm" variant="outline">فتح اعتراض</Button>
        </ActForm>
      )}
      {open.length === 0 ? <p className="text-sm text-muted">لا اعتراضات مفتوحة</p> : (
        <ul className="divide-y divide-line/70">
          {open.map((d) => (
            <li key={d.id} className="space-y-2 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span dir="ltr" className="font-mono text-xs">{d.reference}</span>
                <span className="font-bold">{formatSAR(d.amount)}</span>
                {d.isTest && <Badge tone="gray">تجريبي</Badge>}
              </div>
              {d.notes && <p className="text-muted">{d.notes}</p>}
              <ActForm action={resolve} hidden={{ id: d.id }}>
                <Button size="sm" variant="success" name="outcome" value="won">كسب الاعتراض</Button>
                <Button size="sm" variant="danger" name="outcome" value="lost">خسارة الاعتراض</Button>
              </ActForm>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
