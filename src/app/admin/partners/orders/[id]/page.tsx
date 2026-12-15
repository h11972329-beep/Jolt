import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadOrder } from "@/lib/purchases/orders.server";
import { orderComplaints, orderReview } from "@/lib/oversight/oversight.server";
import { OrderSummary } from "@/components/purchases/order-summary";
import { OrderTimeline } from "@/components/purchases/order-timeline";
import { OrderComplaints } from "@/components/oversight/order-complaints";
import { Stars } from "@/components/oversight/review-panel";
import { loadInquiry } from "@/lib/partners/inquiries.server";
import { closeInquiry, sendInquiryMessage } from "@/lib/partners/actions";
import { InquiryThreadView } from "@/components/partners/thread";

export const metadata: Metadata = { title: "طلب شراء" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read-only for admins: the parties act on their own pages. */
export default async function AdminPartnerOrder({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const view = UUID.test(id) ? await loadOrder(id) : null;
  if (!view) notFound();
  const [complaints, review, thread] = await Promise.all([orderComplaints(id), orderReview(id), view.inquiryId ? loadInquiry(view.inquiryId) : null]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/admin/partners?kind=orders" className="text-sm font-semibold text-jolt">← أسعار الشركاء</Link>
      <h1 className="text-2xl font-bold text-ink">{view.reference} · {view.productName}</h1>
      <p className="text-sm text-muted">عرض فقط: المورد والمالك ينفّذان الإجراءات من صفحاتهما.</p>
      <OrderSummary view={view} />
      <section className="rounded-card border border-line bg-white p-4">
        <h2 className="mb-3 text-lg font-bold text-ink">مراحل الطلب</h2>
        <OrderTimeline events={view.events} />
      </section>
      {complaints.length > 0 && (
        <section className="space-y-2 rounded-card border border-line bg-white p-4">
          <h2 className="text-lg font-bold text-ink">الشكاوى</h2>
          <OrderComplaints complaints={complaints} base="/admin/partners/complaints" />
        </section>
      )}
      {thread && <InquiryThreadView embedded thread={thread} send={sendInquiryMessage} close={closeInquiry} />}
      {review && (
        <section className="space-y-1 rounded-card border border-line bg-white p-4 text-sm">
          <h2 className="text-lg font-bold text-ink">التقييم</h2>
          <Stars n={review.stars} />{review.comment && <p>{review.comment}</p>}{review.hidden && <p className="text-xs text-muted">مخفي</p>}
        </section>
      )}
    </div>
  );
}
