"use client";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { Stars } from "@/components/oversight/review-panel";
import type { Review } from "@/lib/oversight/oversight";

/** One review on the admin's supplier page: hide it (with a note) or show it again. */
export function HideReview({ review: r, supplier, action }: { review: Review; supplier: string; action: OrderAction }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <li className="space-y-2 py-3 text-sm">
      <div className="flex items-center justify-between gap-2"><Stars n={r.stars} /><span className="text-xs text-muted">{r.productName}</span></div>
      {r.comment && <p className="leading-7">{r.comment}</p>}
      {r.reply && <p className="text-xs text-muted">ردّ المورد: {r.reply}</p>}
      <form action={run} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="review" value={r.id} />
        <input type="hidden" name="supplier" value={supplier} />
        <input type="hidden" name="hidden" value={r.hidden ? "false" : "true"} />
        {!r.hidden && <Input name="note" aria-label="سبب الإخفاء" placeholder="سبب الإخفاء" className="max-w-xs" maxLength={500} />}
        <Button type="submit" size="sm" variant="outline" loading={pending}>{r.hidden ? "إظهار التقييم" : "إخفاء التقييم"}</Button>
        {r.hidden && <span className="text-xs text-muted">مخفي عن صفحة المورد</span>}
      </form>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </li>
  );
}
