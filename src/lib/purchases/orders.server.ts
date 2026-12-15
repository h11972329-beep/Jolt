import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { supplierMediaUrl } from "@/lib/supplier/data.server";
import { signedReceiptUrls } from "./receipts.server";
import { toOrderRow, toOrderView, type OrderRow, type OrderView } from "./orders";

export type OrderFilter = "all" | "active" | "done";

/** The caller's orders: the owner's own, or the supplier's received ones. */
export async function listMyOrders(filter: OrderFilter = "all", q: string | null = null): Promise<OrderRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("my_orders", { p_filter: filter, p_q: q });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown[]).map((r) => toOrderRow(r, supplierMediaUrl));
}

/** One order the caller is part of (or null), with ten-minute links to its receipts. */
export async function loadOrder(id: string): Promise<OrderView | null> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("order_view", { p_order: id });
  if (error || !data) return null;
  const signed = await signedReceiptUrls(((data as { receipts?: string[] }).receipts ?? []));
  return toOrderView(data, supplierMediaUrl, signed);
}

export async function supplierOrderCounts(): Promise<{ new: number; inProgress: number; completed: number; totalValue: number }> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("supplier_order_counts");
  const d = (data ?? {}) as Record<string, number>;
  return { new: Number(d.new ?? 0), inProgress: Number(d.in_progress ?? 0), completed: Number(d.completed ?? 0), totalValue: Number(d.total_value ?? 0) };
}
