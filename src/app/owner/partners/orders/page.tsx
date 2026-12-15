import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session.server";
import { listMyOrders } from "@/lib/purchases/orders.server";
import { OrderList } from "@/components/purchases/order-list";
import { OrderTabs, parseFilter } from "@/components/purchases/order-tabs";

export const metadata: Metadata = { title: "طلباتي" };

export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  await requireRole("owner");
  const filter = parseFilter((await searchParams).filter);
  const rows = await listMyOrders(filter);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/owner/partners" className="text-sm font-semibold text-jolt">← أسعار شركاء Jolt</Link>
      <h1 className="text-2xl font-bold text-ink">طلباتي</h1>
      <OrderTabs base="/owner/partners/orders" current={filter} />
      <OrderList rows={rows} base="/owner/partners/orders" side="owner" />
    </div>
  );
}
