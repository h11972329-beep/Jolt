import type { OrderAction } from "@/components/purchases/order-action";
import type { Complaint, Review } from "@/lib/oversight/oversight";
import { ComplaintDialog } from "./complaint-dialog";
import { OrderComplaints } from "./order-complaints";
import { ReviewPanel } from "./review-panel";

/** The order page's complaints (list and «تقديم شكوى» while none of the caller's side is open) and its review. */
export function OrderOversight({ order, status, side, complaints, review, actions }: {
  order: string; status: string; side: "owner" | "supplier"; complaints: Complaint[]; review: Review | null;
  actions: { complain: OrderAction; review: OrderAction; reply: OrderAction };
}) {
  const mineOpen = complaints.some((k) => k.side === side && k.open);
  const base = side === "owner" ? "/owner/partners/complaints" : "/supplier/complaints";
  return (
    <>
      <ReviewPanel order={order} status={status} role={side} review={review} actions={{ review: actions.review, reply: actions.reply }} />
      <section aria-labelledby="order-complaints" className="space-y-3 rounded-card border border-line bg-white p-4">
        <h2 id="order-complaints" className="text-lg font-bold text-ink">الشكاوى</h2>
        {complaints.length === 0 && <p className="text-sm text-muted">إن واجهت مشكلة في هذا الطلب يمكنك تقديم شكوى تراجعها إدارة Jolt.</p>}
        <OrderComplaints complaints={complaints} base={base} />
        {!mineOpen && <ComplaintDialog action={actions.complain} order={order} side={side} />}
      </section>
    </>
  );
}
