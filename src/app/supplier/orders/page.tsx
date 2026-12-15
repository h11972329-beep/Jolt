import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { listMyOrders } from "@/lib/purchases/orders.server";
import { NotSupplier } from "@/components/supplier/not-supplier";
import { OrderList } from "@/components/purchases/order-list";
import { OrderTabs, parseFilter } from "@/components/purchases/order-tabs";
import { SupplierCentreTabs } from "@/components/purchases/supplier-tabs";
import { supplierNegotiationCounts } from "@/lib/negotiations/negotiations.server";
import { fieldClass } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "طلبات الشراء" };

export default async function SupplierOrdersPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string }> }) {
  const user = await requireRole("supplier");
  if (!user.roles.includes("supplier")) return <NotSupplier />;
  const [me, sp] = await Promise.all([loadMySupplier(), searchParams]);
  if (!me) return <NotSupplier />;
  const filter = parseFilter(sp.filter);
  const q = (sp.q ?? "").trim().slice(0, 60);
  const rows = await listMyOrders(filter, q || null);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold text-ink">مركز العملاء والطلبات</h1>
      <SupplierCentreTabs current="orders" myTurn={(await supplierNegotiationCounts()).myTurn} />
      <form role="search" className="flex gap-2">
        <input type="hidden" name="filter" value={filter} />
        <input name="q" defaultValue={q} placeholder="ابحث باسم المالك أو المنتج أو رقم الطلب" aria-label="ابحث في الطلبات" className={cn(fieldClass, "h-11 flex-1")} />
        <Button type="submit" variant="outline">بحث</Button>
      </form>
      <OrderTabs base="/supplier/orders" current={filter} />
      <OrderList rows={rows} base="/supplier/orders" side="supplier" />
    </div>
  );
}
