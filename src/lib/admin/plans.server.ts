import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { AdminPlan } from "./plans";

export async function listPlansForAdmin(): Promise<AdminPlan[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("plans").select("key, name, price_monthly, audience, features").eq("audience", "owner").order("sort_order");
  return (data ?? []).map((p) => ({ key: p.key, name: p.name, price: Number(p.price_monthly), audience: p.audience,
    partnerPricing: (p.features as Record<string, unknown> | null)?.partner_pricing === true }));
}
