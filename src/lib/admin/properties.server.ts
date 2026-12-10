import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { AdminPropertyRow } from "@/components/admin/properties-table";

export const PROPERTY_TABS = ["pending", "active", "suspended", "draft"] as const;
export type PropertyTab = (typeof PROPERTY_TABS)[number];
const STATUS: Record<PropertyTab, AdminPropertyRow["status"]> = { pending: "pending_review", active: "active", suspended: "suspended", draft: "draft" };

type Raw = {
  id: string; name: string; slug: string; status: AdminPropertyRow["status"]; bookings_enabled: boolean; license_number: string | null;
  license_approved_at: string | null; review_note: string | null; updated_at: string;
  owner: { full_name: string | null; phone: string | null } | null; city: { name_ar: string } | null;
};

/** Properties in one review tab (the oldest waiting first in «pending»), read with the admin's session. */
export async function loadAdminProperties(tab: PropertyTab): Promise<AdminPropertyRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("properties")
    .select("id, name, slug, status, bookings_enabled, license_number, license_approved_at, review_note, updated_at, owner:users!properties_owner_id_fkey(full_name, phone), city:cities(name_ar)")
    .eq("status", STATUS[tab]).order("updated_at", { ascending: tab === "pending" }).limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Raw[]).map((p) => ({
    id: p.id, name: p.name, slug: p.slug, status: p.status, bookingsEnabled: p.bookings_enabled, licenseNumber: p.license_number,
    licenseApprovedAt: p.license_approved_at, ownerName: p.owner?.full_name ?? null, ownerPhone: p.owner?.phone ?? null,
    city: p.city?.name_ar ?? null, reviewNote: p.review_note, updatedAt: p.updated_at,
  }));
}

/** How many properties each tab holds. */
export async function countAdminProperties(): Promise<Record<PropertyTab, number>> {
  const sb = await createServerSupabase();
  const counts = await Promise.all(PROPERTY_TABS.map((t) =>
    sb.from("properties").select("id", { count: "exact", head: true }).eq("status", STATUS[t]).then((r) => r.count ?? 0)));
  return Object.fromEntries(PROPERTY_TABS.map((t, i) => [t, counts[i]])) as Record<PropertyTab, number>;
}
