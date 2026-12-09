import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { StuckOrder } from "@/components/admin/stuck-orders";

/** Overdue open service orders and recent auto-completions (admins only; the RPC refuses anyone else). */
export async function loadStuckOrders(): Promise<StuckOrder[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("admin_stuck_orders");
  if (error) throw new Error(`admin_stuck_orders: ${error.message}`);
  return (data ?? []) as StuckOrder[];
}
