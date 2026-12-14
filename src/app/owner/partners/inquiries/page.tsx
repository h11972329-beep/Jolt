import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { listMyInquiries } from "@/lib/partners/inquiries.server";
import { InquiryList } from "@/components/partners/inquiry-list";

export const metadata: Metadata = { title: "استفساراتي" };

export default async function MyInquiriesPage() {
  await requireRole("owner");
  const rows = await listMyInquiries("owner");
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/owner/partners" className="text-sm font-semibold text-jolt">← أسعار شركاء Jolt</Link>
      <h1 className="text-2xl font-bold text-ink">استفساراتي</h1>
      <InquiryList rows={rows} side="owner" />
    </div>
  );
}
