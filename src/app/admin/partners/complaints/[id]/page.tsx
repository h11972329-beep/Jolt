import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session.server";
import { loadComplaint } from "@/lib/oversight/oversight.server";
import { sendComplaintMessage, setComplaintStatus } from "@/lib/oversight/actions";
import { ComplaintThread } from "@/components/oversight/complaint-thread";
import { DecisionForm } from "@/components/oversight/admin/decision-form";

export const metadata: Metadata = { title: "شكوى" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminComplaint({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const k = UUID.test(id) ? await loadComplaint(id) : null;
  if (!k) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/admin/partners/complaints" className="text-sm font-semibold text-jolt">← الشكاوى</Link>
      <h1 className="text-2xl font-bold text-ink">شكوى {k.reference} · {k.productName}</h1>
      <p className="text-sm text-muted">المورد: {k.supplierName} · المالك: {k.ownerName} · <Link href={`/admin/partners/orders/${k.orderId}`} className="font-semibold text-jolt">الطلب {k.orderReference}</Link></p>
      <DecisionForm complaint={k} action={setComplaintStatus} />
      <ComplaintThread complaint={k} send={sendComplaintMessage} />
    </div>
  );
}
