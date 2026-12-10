import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { auditDiff, ENTITY_LABEL } from "@/lib/admin/audit";
import type { AuditRow } from "@/components/admin/audit-list";

export const AUDIT_PAGE = 50;
const UUID = /^[0-9a-f-]{36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type AuditFilter = { entity?: string; actor?: string; from?: string; page: number };
type Raw = { id: number; actor_id: string | null; action: string; entity: string; entity_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string };

/** One page of the audit log, newest first. `actor` is a user id or "system"; `from` a Riyadh day (YYYY-MM-DD). */
export async function loadAudit({ entity, actor, from, page }: AuditFilter): Promise<{ rows: AuditRow[]; hasMore: boolean }> {
  const sb = await createServerSupabase();
  const start = Math.max(0, page) * AUDIT_PAGE;
  let q = sb.from("audit_logs").select("id, actor_id, action, entity, entity_id, before, after, created_at")
    .order("id", { ascending: false }).range(start, start + AUDIT_PAGE);
  if (entity && entity in ENTITY_LABEL) q = q.eq("entity", entity);
  if (actor === "system") q = q.is("actor_id", null);
  else if (actor && UUID.test(actor)) q = q.eq("actor_id", actor);
  if (from && DAY.test(from)) q = q.gte("created_at", `${from}T00:00:00+03:00`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const raw = (data ?? []) as Raw[];
  const ids = [...new Set(raw.map((r) => r.actor_id).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: us } = await sb.from("users").select("id, full_name").in("id", ids);
    for (const u of (us ?? []) as { id: string; full_name: string }[]) names.set(u.id, u.full_name || "—");
  }
  return {
    hasMore: raw.length > AUDIT_PAGE,
    rows: raw.slice(0, AUDIT_PAGE).map((r) => ({
      id: r.id, action: r.action, entity: r.entity, entityId: r.entity_id, createdAt: r.created_at,
      actorName: r.actor_id ? (names.get(r.actor_id) ?? "—") : null, changes: auditDiff(r.action, r.before, r.after),
    })),
  };
}

/** Super admins, for the actor filter. */
export async function loadAuditActors(): Promise<{ id: string; name: string }[]> {
  const sb = await createServerSupabase();
  const { data } = await sb.from("user_roles").select("user_id, roles!inner(key), users(full_name)").eq("roles.key", "super_admin");
  return ((data ?? []) as unknown as { user_id: string; users: { full_name: string } | null }[])
    .map((r) => ({ id: r.user_id, name: r.users?.full_name || "—" }));
}
