import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { toDashboardStats, type DashboardStats } from "@/lib/admin/dashboard";

/** The admin's dashboard numbers (real money only), read with the admin's own session. */
export async function loadDashboardStats(): Promise<DashboardStats> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("admin_dashboard_stats");
  if (error) throw new Error(error.message);
  return toDashboardStats((data ?? {}) as Record<string, unknown>);
}
