import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadInquiry } from "@/lib/partners/inquiries.server";
import { closeInquiry, sendInquiryMessage } from "@/lib/partners/actions";
import { InquiryThreadView } from "@/components/partners/thread";

export const metadata: Metadata = { title: "استفسار" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SupplierInquiryPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("supplier");
  const { id } = await params;
  const thread = UUID.test(id) ? await loadInquiry(id) : null;
  if (!thread) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/supplier/inbox" className="text-sm font-semibold text-jolt">← مركز العملاء والطلبات</Link>
      <InquiryThreadView thread={thread} send={sendInquiryMessage} close={closeInquiry} />
    </div>
  );
}
