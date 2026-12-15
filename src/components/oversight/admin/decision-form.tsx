"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { decisionSchema, type Complaint } from "@/lib/oversight/oversight";

/** The admin starts reviewing an open complaint, or closes it as resolved / rejected with a note both parties read. */
export function DecisionForm({ complaint: k, action }: { complaint: Complaint; action: OrderAction }) {
  const [error, setError] = useState<string | null>(null);
  const { state, run, pending } = useOrderAction(action);
  if (!k.open) return null;
  const id = `decision-${k.id}`;
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-4 rounded-card border border-line bg-white p-4">
      <h2 id={`${id}-h`} className="text-lg font-bold text-ink">قرار الإدارة</h2>
      {k.status === "open" && (
        <form action={run}>
          <input type="hidden" name="complaint" value={k.id} />
          <input type="hidden" name="status" value="in_review" />
          <Button type="submit" variant="outline" loading={pending}>بدء المراجعة</Button>
        </form>
      )}
      <form action={run} className="space-y-3" noValidate onSubmit={(e) => {
        const fd = new FormData(e.currentTarget);
        const r = decisionSchema.safeParse({ status: fd.get("status") ?? "", note: fd.get("note") });
        if (!r.success) { e.preventDefault(); setError(purchaseErrorMessage(r.error.issues[0]?.message)); } else setError(null);
      }}>
        <input type="hidden" name="complaint" value={k.id} />
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="sr-only">النتيجة</legend>
          <label className="flex items-center gap-2"><input type="radio" name="status" value="resolved" defaultChecked />تم الحل</label>
          <label className="flex items-center gap-2"><input type="radio" name="status" value="rejected" />مرفوضة</label>
        </fieldset>
        <div>
          <Label htmlFor={id} required>نص القرار (يصل للطرفين)</Label>
          <Textarea id={id} name="note" rows={3} maxLength={1000} />
        </div>
        <p className="text-xs text-muted">Jolt لا تحتجز الأموال: القرار توثيق واتفاق بين الطرفين، وأي استرداد يتم بينهما مباشرة.</p>
        {(error || (!state.ok && state.message)) && <FieldError>{error ?? state.message}</FieldError>}
        <Button type="submit" loading={pending}>تسجيل القرار</Button>
      </form>
    </section>
  );
}
