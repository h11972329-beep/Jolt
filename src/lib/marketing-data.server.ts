import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createPublicSupabase } from "@/lib/supabase/public";
import { DEFAULT_CATEGORIES, plansFromRows, type Category, type Plan } from "@/lib/marketing-data";

export async function getPlans(): Promise<Plan[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("plans");
  try {
    const sb = createPublicSupabase();
    if (!sb) return [];
    const { data, error } = await sb
      .from("plans")
      .select("key,name,description,price_monthly,features,active,sort_order")
      .eq("audience", "owner");
    return error || !data ? [] : plansFromRows(data);
  } catch {
    return [];
  }
}

export async function getCategories(): Promise<Category[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("service_categories");
  try {
    const sb = createPublicSupabase();
    if (!sb) return DEFAULT_CATEGORIES;
    const { data, error } = await sb.from("service_categories").select("key,name_ar,icon").order("sort_order");
    return error || !data?.length ? DEFAULT_CATEGORIES : data;
  } catch {
    return DEFAULT_CATEGORIES;
  }
}
