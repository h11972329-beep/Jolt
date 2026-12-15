import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadNegotiation } from "@/lib/negotiations/negotiations.server";
import { NEGOTIATION_STATUS_LABEL, NEGOTIATION_STATUS_TONE } from "@/lib/negotiations/negotiations";
import { OfferTimeline } from "@/components/negotiations/offer-timeline";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "تفاوض" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminPartnerNegotiation({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const n = UUID.test(id) ? await loadNegotiation(id) : null;
  if (!n) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/admin/partners?kind=negotiations" className="text-sm font-semibold text-jolt">← أسعار الشركاء</Link>
      <h1 className="text-2xl font-bold text-ink">{n.reference} · {n.productName}</h1>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <Badge tone={NEGOTIATION_STATUS_TONE[n.status]}>{NEGOTIATION_STATUS_LABEL[n.status]}</Badge>
        {n.supplierName} · {n.ownerName} · {n.city} · الكمية {n.quantity}
      </p>
      {n.inquiryId && <Link href={`/admin/partners/inquiries/${n.inquiryId}`} className="me-4 text-sm font-semibold text-jolt">المحادثة ←</Link>}
      {n.orderId && <Link href={`/admin/partners/orders/${n.orderId}`} className="text-sm font-semibold text-jolt">الطلب الناتج ←</Link>}
      <section className="rounded-card border border-line bg-white p-4">
        <OfferTimeline offers={n.offers} role="admin" />
      </section>
    </div>
  );
}
