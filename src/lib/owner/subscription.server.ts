import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { toMySubscription, type MySubscription, type OwnerPlan } from "./subscription";

/** The signed-in owner's subscription (null before their first chalet is approved and with no transfer). */
export async function loadMySubscription(): Promise<MySubscription> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("my_subscription");
  if (error) return null;
  return toMySubscription(data);
}

/** The plans an owner can pay for, cheapest first. */
export async function ownerPlans(): Promise<OwnerPlan[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("plans").select("key, name, price_monthly, features")
    .eq("audience", "owner").eq("active", true).gt("price_monthly", 0).order("price_monthly");
  return (data ?? []).map((p) => ({ key: p.key, name: p.name, price: Number(p.price_monthly),
    premium: (p.features as Record<string, unknown> | null)?.services_marketplace === true }));
}
