import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { OutboxRow } from "@/components/admin/outbox-card";

/** The newest unsent guest messages (RLS: admins only). */
export async function loadOutbox(limit = 20): Promise<OutboxRow[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("notifications").select("id, type, phone, payload, status, created_at")
    .in("status", ["queued", "skipped"]).not("phone", "is", null).order("created_at", { ascending: false }).limit(limit);
  return (data ?? []).map((n) => ({ id: n.id, type: n.type, phone: n.phone as string, payload: (n.payload ?? {}) as Record<string, unknown>, status: n.status, createdAt: n.created_at }));
}
