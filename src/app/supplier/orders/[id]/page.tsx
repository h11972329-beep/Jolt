import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadOrder } from "@/lib/purchases/orders.server";
import { cancelOrder, supplierAdvance, supplierConfirm, supplierConfirmPayment } from "@/lib/purchases/actions";
import { loadInquiry } from "@/lib/partners/inquiries.server";
import { closeInquiry, sendInquiryMessage } from "@/lib/partners/actions";
import { OrderSummary } from "@/components/purchases/order-summary";
import { OrderTimeline } from "@/components/purchases/order-timeline";
import { SupplierOrderActions } from "@/components/purchases/supplier-order-actions";
import { InquiryThreadView } from "@/components/partners/thread";
import { OrderOversight } from "@/components/oversight/order-oversight";
import { orderComplaints, orderReview } from "@/lib/oversight/oversight.server";
import { openComplaint, replyReview, reviewOrder } from "@/lib/oversight/actions";

export const metadata: Metadata = { title: "طلب شراء" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SupplierOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("supplier");
  const { id } = await params;
  const view = UUID.test(id) ? await loadOrder(id) : null;
  if (!view || view.role !== "supplier") notFound();
  const [thread, complaints, review] = await Promise.all([view.inquiryId ? loadInquiry(view.inquiryId) : null, orderComplaints(view.id), orderReview(view.id)]);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/supplier/orders" className="text-sm font-semibold text-jolt">← طلبات الشراء</Link>
      <h1 className="text-2xl font-bold text-ink">{view.productName}</h1>
      <SupplierOrderActions view={view} actions={{ confirm: supplierConfirm, payment: supplierConfirmPayment, advance: supplierAdvance, cancel: cancelOrder }} />
      <OrderSummary view={view} />
      <section aria-labelledby="order-history" className="rounded-card border border-line bg-white p-4">
        <h2 id="order-history" className="mb-3 text-lg font-bold text-ink">مراحل الطلب</h2>
        <OrderTimeline events={view.events} />
      </section>
      <OrderOversight order={view.id} status={view.status} side="supplier" complaints={complaints} review={review}
        actions={{ complain: openComplaint, review: reviewOrder, reply: replyReview }} />
      {thread && <InquiryThreadView embedded thread={thread} send={sendInquiryMessage} close={closeInquiry} />}
    </div>
  );
}
