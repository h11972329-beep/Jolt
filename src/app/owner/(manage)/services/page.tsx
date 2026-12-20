import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { requireOwnerProperty } from "@/lib/owner/current-property.server";
import { loadPropertyServices } from "@/lib/owner/services.server";
import { loadCategories } from "@/lib/provider/data.server";
import { getFlags } from "@/lib/flags.server";
import { ManageHeader } from "@/components/owner/manage-header";
import { GrowTabs } from "@/components/owner/grow-tabs";
import { ServicesPicker } from "@/components/owner/services-picker";
import { loadOwnerServiceOrders } from "@/lib/orders/data.server";
import { ServiceOrders } from "@/components/owner/service-orders";
import { toggleService } from "./actions";

export const metadata: Metadata = { title: "زد أرباحك" };

export default async function OwnerServicesPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const user = await requireRole("owner");
  const { p: requested } = await searchParams;
  const { property: p, all } = await requireOwnerProperty(requested);
  const [{ premium, rows }, categories, flags, orders] = await Promise.all([
    loadPropertyServices(p.id, user.id), loadCategories(), getFlags(), loadOwnerServiceOrders(p.id)]);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <ManageHeader title="زد أرباحك" hint="اختر الخدمات التي تظهر لضيوفك في صفحة الشاليه" property={p} all={all} />
      <GrowTabs current="services" property={p.id} />
      <ServicesPicker propertyId={p.id} premium={premium} marketplaceOn={flags.services_marketplace} categories={categories} rows={rows} toggle={toggleService} />
      <section aria-labelledby="orders-h" className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
        <h2 id="orders-h" className="font-bold text-ink">طلبات الخدمات على هذا الشاليه</h2>
        <div className="mt-2"><ServiceOrders orders={orders} /></div>
      </section>
    </div>
  );
}
