import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Cookie-less anon client for public pages (RLS applies as `anon`). Returns null when Supabase is not
 * configured, so public pages can still render their bundled defaults.
 */
export function createPublicSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function storagePublicBase(): string {
  return `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "")}/storage/v1/object/public`;
}
