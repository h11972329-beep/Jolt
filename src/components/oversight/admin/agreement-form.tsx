"use client";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";

type State = { current: { version: number; body: string; publishedAt: string } | null; accepted: number; suppliers: number; pending: { id: string; tradeName: string }[] };

/** Publishing a version asks every approved supplier to accept it before publishing products or confirming orders. */
export function AgreementForm({ state: s, action }: { state: State; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <div className="space-y-4">
      {s.current ? (
        <section className="space-y-2 rounded-card border border-line bg-white p-4 text-sm">
          <p className="font-semibold text-ink">النسخة الحالية {s.current.version} · وافق {s.accepted} من {s.suppliers} موردين معتمدين</p>
          {s.pending.length > 0 && (
            <details><summary className="cursor-pointer text-jolt">لم يوافقوا بعد ({s.pending.length})</summary>
              <ul className="mt-2 list-inside list-disc">{s.pending.map((p) => <li key={p.id}>{p.tradeName}</li>)}</ul></details>
          )}
        </section>
      ) : <p className="rounded-control bg-ink/[0.04] px-4 py-3 text-sm">لم تُنشر اتفاقية بعد، والموردون يعملون دون شرط الموافقة.</p>}
      <form action={run} className="space-y-3 rounded-card border border-line bg-white p-4">
        <Label htmlFor="agreement-body" required>نص الاتفاقية</Label>
        <Textarea id="agreement-body" name="body" rows={14} maxLength={20000} defaultValue={s.current?.body ?? ""} />
        <p className="text-xs text-muted">النشر ينشئ نسخة جديدة ويطلب موافقة كل الموردين عليها؛ حتى يوافقوا لا يمكنهم نشر منتجات أو تأكيد طلبات، ويبقى الإلغاء متاحاً.</p>
        {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
        <Button type="submit" loading={pending}>نشر نسخة جديدة</Button>
      </form>
    </div>
  );
}
