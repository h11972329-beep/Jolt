import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadNegotiation } from "@/lib/negotiations/negotiations.server";
import { acceptOffer, counterOffer, declineNegotiation, withdrawNegotiation } from "@/lib/negotiations/actions";
import { loadInquiry } from "@/lib/partners/inquiries.server";
import { closeInquiry, sendInquiryMessage } from "@/lib/partners/actions";
import { NegotiationPanel } from "@/components/negotiations/negotiation-panel";
import { InquiryThreadView } from "@/components/partners/thread";

export const metadata: Metadata = { title: "تفاوض" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SupplierNegotiationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("supplier");
  const { id } = await params;
  const view = UUID.test(id) ? await loadNegotiation(id) : null;
  if (!view || view.role !== "supplier") notFound();
  const thread = view.inquiryId ? await loadInquiry(view.inquiryId) : null;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/supplier/negotiations" className="text-sm font-semibold text-jolt">← التفاوض</Link>
      <h1 className="text-2xl font-bold text-ink">{view.productName}{view.variantName && ` — ${view.variantName}`}</h1>
      <p className="text-sm text-muted">
        {view.quantity} قطعة{view.withDelivery ? " · مع التوصيل" : ""}{view.withInstallation ? " · مع التركيب" : ""}.
        السعر الذي يتفق عليه الطرفان يصدر عرض سعر ملزماً لك حتى تاريخ صلاحيته.
      </p>
      <NegotiationPanel view={view} orderBase="/supplier/orders"
        actions={{ counter: counterOffer, accept: acceptOffer, decline: declineNegotiation, withdraw: withdrawNegotiation }} />
      {thread && <InquiryThreadView embedded thread={thread} send={sendInquiryMessage} close={closeInquiry} />}
    </div>
  );
}
