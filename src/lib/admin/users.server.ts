import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { AdminUserRow } from "@/components/admin/users-table";
import type { AdminFlagRow } from "@/components/admin/flags-list";
import { FLAG_DEFAULTS, type FlagKey } from "@/lib/flags";

type RawUser = { id: string; full_name: string; email: string | null; phone: string | null; status: AdminUserRow["status"]; created_at: string;
  user_roles: { roles: { key: string } | null }[] };

/** Strip characters that carry meaning in a PostgREST `or` filter or an ilike pattern. */
const term = (q: string) => q.replace(/[,()*%_\\:."']/g, " ").trim().slice(0, 60);

/** The 50 newest users, optionally matching `q` in name, email or phone. */
export async function loadAdminUsers(q: string): Promise<AdminUserRow[]> {
  const sb = await createServerSupabase();
  let query = sb.from("users").select("id, full_name, email, phone, status, created_at, user_roles(roles(key))")
    .order("created_at", { ascending: false }).limit(50);
  const t = term(q);
  if (t) query = query.or(`full_name.ilike.*${t}*,email.ilike.*${t}*,phone.ilike.*${t}*`);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as RawUser[]).map((u) => ({
    id: u.id, fullName: u.full_name, email: u.email, phone: u.phone, status: u.status, createdAt: u.created_at,
    roles: u.user_roles.map((r) => r.roles?.key).filter((k): k is string => !!k),
  }));
}

/** The six launch switches with who changed each last. */
export async function loadAdminFlags(): Promise<AdminFlagRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("feature_flags").select("key, enabled, updated_at, updater:users!feature_flags_updated_by_fkey(full_name)");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as { key: string; enabled: boolean; updated_at: string; updater: { full_name: string } | null }[];
  return (Object.keys(FLAG_DEFAULTS) as FlagKey[]).flatMap((key) => {
    const r = rows.find((x) => x.key === key);
    return r ? [{ key, enabled: r.enabled, updatedAt: r.updated_at, updatedBy: r.updater?.full_name || null }] : [];
  });
}
