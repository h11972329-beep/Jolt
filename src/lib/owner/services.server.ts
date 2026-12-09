import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { storagePublicBase } from "@/lib/supabase/public";
import type { CatalogRow } from "@/components/owner/services-picker";

/** Approved services that reach this chalet's city, and whether the owner's plan may show them. */
export async function loadPropertyServices(propertyId: string, ownerId: string): Promise<{ premium: boolean; rows: CatalogRow[] }> {
  const sb = await createServerSupabase();
  const [list, premium] = await Promise.all([
    sb.rpc("services_for_property", { p_property: propertyId }),
    sb.rpc("owner_is_premium", { p_owner: ownerId }),
  ]);
  const base = storagePublicBase();
  type Raw = { service_id: string; category_id: number; name: string; price: number; delivery_fee: number; travel_minutes: number; images: string[]; enabled: boolean };
  return {
    premium: premium.data === true,
    rows: ((list.data ?? []) as Raw[]).map((r) => ({
      serviceId: r.service_id, categoryId: r.category_id, name: r.name, price: Number(r.price), deliveryFee: Number(r.delivery_fee),
      travelMinutes: r.travel_minutes, coverUrl: r.images[0] ? `${base}/service-images/${r.images[0]}` : null, enabled: r.enabled,
    })),
  };
}
