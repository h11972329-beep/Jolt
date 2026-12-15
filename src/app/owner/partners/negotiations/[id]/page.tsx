import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadNegotiation, quoteCheckout } from "@/lib/negotiations/negotiations.server";
import { negotiationActions } from "@/lib/negotiations/negotiations";
import { acceptOffer, buyQuote, counterOffer, declineNegotiation, getQuoteCheckout, withdrawNegotiation } from "@/lib/negotiations/actions";
import { loadInquiry } from "@/lib/partners/inquiries.server";
import { closeInquiry, sendInquiryMessage } from "@/lib/partners/actions";
import { NegotiationPanel } from "@/components/negotiations/negotiation-panel";
import { QuoteCheckoutForm } from "@/components/negotiations/quote-checkout-form";
import { InquiryThreadView } from "@/components/partners/thread";

export const metadata: Metadata = { title: "تفاوض على السعر" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OwnerNegotiationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const { id } = await params;
  const view = UUID.test(id) ? await loadNegotiation(id) : null;
  if (!view || view.role !== "owner") notFound();
  const can = negotiationActions(view);
  let terms = can.buy && view.quote ? await quoteCheckout(view.quote.id, null) : null;
  if (terms?.ok && terms.terms.methods[0]) terms = await quoteCheckout(view.quote!.id, terms.terms.methods[0]);
  const thread = view.inquiryId ? await loadInquiry(view.inquiryId) : null;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/owner/partners/negotiations" className="text-sm font-semibold text-jolt">← مفاوضاتي</Link>
      <h1 className="text-2xl font-bold text-ink">{view.productName}{view.variantName && ` — ${view.variantName}`}</h1>
      <NegotiationPanel view={view} orderBase="/owner/partners/orders"
        actions={{ counter: counterOffer, accept: acceptOffer, decline: declineNegotiation, withdraw: withdrawNegotiation }} />
      {terms && (terms.ok ? (
        <QuoteCheckoutForm negotiation={view.id} quoteId={view.quote!.id} supplierName={view.supplierName} initial={terms.terms}
          getTerms={getQuoteCheckout} action={buyQuote} />
      ) : <p role="alert" className="rounded-control bg-warning-50 px-4 py-3 text-sm">{terms.message}</p>)}
      {thread && <InquiryThreadView embedded thread={thread} send={sendInquiryMessage} close={closeInquiry} />}
    </div>
  );
}
