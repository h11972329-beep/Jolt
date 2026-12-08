import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createPublicSupabase } from "@/lib/supabase/public";
import { FLAG_DEFAULTS, flagsFromRows, type Flags } from "@/lib/flags";

export async function getFlags(): Promise<Flags> {
  "use cache";
  cacheLife("minutes");
  cacheTag("feature_flags");
  try {
    const sb = createPublicSupabase();
    if (!sb) return { ...FLAG_DEFAULTS };
    const { data, error } = await sb.from("feature_flags").select("key,enabled");
    return error || !data ? { ...FLAG_DEFAULTS } : flagsFromRows(data);
  } catch {
    return { ...FLAG_DEFAULTS };
  }
}
