import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { countAdminSuppliers, listAdminSuppliers, SUPPLIER_TABS, type SupplierTab } from "@/lib/admin/suppliers.server";
import { SupplierList } from "@/components/admin/suppliers/supplier-list";
import { StatusPills, SuppliersTabs } from "@/components/admin/suppliers/suppliers-tabs";
import { SUPPLIER_STATUS } from "@/components/admin/suppliers/supplier-status";
import { reviewSupplier } from "@/app/admin/suppliers/actions";

export const metadata: Metadata = { title: "الموردون" };
const LABELS = Object.fromEntries(SUPPLIER_TABS.map((t) => [t, SUPPLIER_STATUS[t].label])) as Record<SupplierTab, string>;

export default async function AdminSuppliers({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireRole("admin");
  const sp = await searchParams;
  const tab: SupplierTab = (SUPPLIER_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as SupplierTab) : "pending_review";
  const [rows, counts] = await Promise.all([listAdminSuppliers(tab), countAdminSuppliers()]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">الموردون (شركاء Jolt)</h1>
      <SuppliersTabs current="stores" />
      <StatusPills base="/admin/suppliers" tabs={SUPPLIER_TABS} current={tab} labels={LABELS} counts={counts} />
      <section aria-label={LABELS[tab]} className="rounded-card border border-line/70 bg-white px-5 shadow-soft">
        <SupplierList rows={rows} review={reviewSupplier} />
      </section>
    </div>
  );
}
