import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { AdminPlan } from "./plans";

export async function listPlansForAdmin(): Promise<AdminPlan[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("admin_plans");
  return ((data ?? []) as Record<string, unknown>[]).map((p) => ({
    key: String(p.key), name: String(p.name), description: (p.description as string | null) ?? null, price: Number(p.price),
    services: p.services === true, partner: p.partner === true, active: p.active === true, subscribers: Number(p.subscribers ?? 0),
  }));
}
