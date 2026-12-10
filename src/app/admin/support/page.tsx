import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { countSupport, loadAdminComplaints, loadInquiries, SUPPORT_TABS, type SupportTab } from "@/lib/admin/support.server";
import { ComplaintsQueue, InquiriesList } from "@/components/admin/support-queues";
import { updateComplaint, updateInquiry } from "@/app/admin/support/actions";
import { cn } from "@/lib/cn";

const LABEL: Record<SupportTab, string> = { open: "مفتوحة", in_progress: "قيد المعالجة", resolved: "محلولة", closed: "مغلقة", inquiries: "رسائل التواصل" };

export default async function AdminSupport({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const tab: SupportTab = (SUPPORT_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as SupportTab) : "open";
  const [counts, complaints, inquiries] = await Promise.all([
    countSupport(), tab === "inquiries" ? null : loadAdminComplaints(tab), tab === "inquiries" ? loadInquiries() : null]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الدعم</h1>
      <nav aria-label="أقسام الدعم" className="flex flex-wrap gap-2">
        {SUPPORT_TABS.map((t) => (
          <Link key={t} href={`/admin/support?tab=${t}`} aria-current={t === tab ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", t === tab ? "border-jolt bg-jolt text-white" : "border-line bg-white text-ink hover:bg-jolt-50")}>
            {LABEL[t]} ({counts[t]})
          </Link>
        ))}
      </nav>
      <section aria-label={LABEL[tab]} className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        {inquiries ? <InquiriesList rows={inquiries} update={updateInquiry} /> : <ComplaintsQueue rows={complaints ?? []} update={updateComplaint} />}
      </section>
    </div>
  );
}
