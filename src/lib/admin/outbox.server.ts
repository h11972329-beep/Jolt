import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { maskEmail } from "@/lib/notifications/guest-email";
import type { OutboxCounts, OutboxRow } from "@/components/admin/outbox-card";

const STATUSES = ["queued", "sending", "sent", "skipped", "failed"] as const;

/** Messages to people outside the app (RLS: admins only): counts by state and the newest unsent. */
export async function loadOutbox(limit = 20): Promise<{ rows: OutboxRow[]; counts: OutboxCounts }> {
  const sb = await createServerSupabase();
  const external = ["email", "sms", "whatsapp"];
  const [list, ...tallies] = await Promise.all([
    sb.from("notifications").select("id, type, channel, phone, email, payload, status, error, created_at")
      .in("channel", external).in("status", ["queued", "sending", "skipped", "failed"])
      .order("created_at", { ascending: false }).limit(limit),
    ...STATUSES.map((s) => sb.from("notifications").select("id", { count: "exact", head: true }).in("channel", external).eq("status", s)),
  ]);
  const counts = Object.fromEntries(STATUSES.map((s, i) => [s, tallies[i].count ?? 0])) as OutboxCounts;
  const rows = (list.data ?? []).map((n) => ({
    id: n.id, type: n.type, channel: n.channel,
    recipient: n.email ? maskEmail(n.email) : (n.phone ?? "—"),
    payload: (n.payload ?? {}) as Record<string, unknown>, status: n.status, error: n.error, createdAt: n.created_at,
  }));
  return { rows, counts };
}
