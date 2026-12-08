import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "@/lib/auth/roles";

export type Profile = { fullName: string; status: string; roles: AppRole[] };

/** Reads the signed-in user's own profile and roles (RLS: users see their own rows). */
export async function loadProfile(sb: SupabaseClient, userId: string): Promise<Profile | null> {
  const { data, error } = await sb
    .from("users")
    .select("full_name, status, user_roles(roles(key))")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return null;
  const rows = (data.user_roles ?? []) as unknown as { roles: { key: AppRole } | { key: AppRole }[] | null }[];
  const roles = rows.flatMap((r) => (Array.isArray(r.roles) ? r.roles : r.roles ? [r.roles] : [])).map((r) => r.key);
  return { fullName: data.full_name ?? "", status: data.status ?? "active", roles };
}
