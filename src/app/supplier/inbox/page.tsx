import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { listMyInquiries } from "@/lib/partners/inquiries.server";
import { InquiryList } from "@/components/partners/inquiry-list";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { cn } from "@/lib/cn";
import { SupplierCentreTabs } from "@/components/purchases/supplier-tabs";
import { supplierNegotiationCounts } from "@/lib/negotiations/negotiations.server";

export const metadata: Metadata = { title: "مركز العملاء والطلبات" };
const FILTERS = [{ key: "all", label: "الكل" }, { key: "waiting", label: "بانتظار ردي" }, { key: "closed", label: "مغلقة" }] as const;

export default async function SupplierInboxPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [me, sp] = await Promise.all([loadMySupplier(), searchParams]);
  if (!me) return <NotSupplier />;
  const f = FILTERS.find((x) => x.key === sp.f)?.key ?? "all";
  const rows = await listMyInquiries("supplier", f);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold text-ink">مركز العملاء والطلبات</h1>
      <SupplierCentreTabs current="inquiries" myTurn={(await supplierNegotiationCounts()).myTurn} />
      <nav aria-label="تصفية" className="flex gap-2">
        {FILTERS.map((x) => (
          <Link key={x.key} href={x.key === "all" ? "/supplier/inbox" : `/supplier/inbox?f=${x.key}`} aria-current={f === x.key ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1.5 text-sm", f === x.key ? "border-jolt bg-jolt text-white" : "border-line bg-white")}>{x.label}</Link>
        ))}
      </nav>
      <InquiryList rows={rows} side="supplier" />
    </div>
  );
}
