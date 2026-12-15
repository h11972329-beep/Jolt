import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadComplaint } from "@/lib/oversight/oversight.server";
import { sendComplaintMessage } from "@/lib/oversight/actions";
import { ComplaintThread } from "@/components/oversight/complaint-thread";

export const metadata: Metadata = { title: "شكوى" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SupplierComplaintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("supplier");
  const { id } = await params;
  const complaint = UUID.test(id) ? await loadComplaint(id) : null;
  if (!complaint || complaint.role !== "supplier") notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={`/supplier/orders/${complaint.orderId}`} className="text-sm font-semibold text-jolt">← الطلب {complaint.orderReference}</Link>
      <h1 className="text-2xl font-bold text-ink">شكوى {complaint.reference} · {complaint.productName}</h1>
      <ComplaintThread complaint={complaint} send={sendComplaintMessage} />
    </div>
  );
}
