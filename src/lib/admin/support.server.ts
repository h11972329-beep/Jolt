import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { AdminComplaintRow, AdminInquiryRow } from "@/components/admin/support-queues";

export const SUPPORT_TABS = ["open", "in_progress", "resolved", "closed", "inquiries"] as const;
export type SupportTab = (typeof SUPPORT_TABS)[number];

type Raw = {
  id: string; subject: string; body: string; status: AdminComplaintRow["status"]; resolution: string | null; reporter_kind: AdminComplaintRow["reporterKind"];
  reporter_phone: string | null; created_at: string;
  reporter: { full_name: string | null; phone: string | null } | null; assignee: { full_name: string | null } | null;
  booking: { reference: string } | null; order: { reference: string } | null; property: { name: string } | null;
};

/** Complaints in one status, oldest waiting first while open. */
export async function loadAdminComplaints(status: AdminComplaintRow["status"]): Promise<AdminComplaintRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("complaints")
    .select("id, subject, body, status, resolution, reporter_kind, reporter_phone, created_at, "
      + "reporter:users!complaints_reporter_user_id_fkey(full_name, phone), assignee:users!complaints_assigned_to_fkey(full_name), "
      + "booking:bookings(reference), order:service_orders(reference), property:properties(name)")
    .eq("status", status).order("created_at", { ascending: status === "open" || status === "in_progress" }).limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Raw[]).map((c) => ({
    id: c.id, subject: c.subject, body: c.body, status: c.status, resolution: c.resolution, reporterKind: c.reporter_kind,
    reporterName: c.reporter?.full_name || null, reporterPhone: c.reporter?.phone ?? c.reporter_phone,
    bookingRef: c.booking?.reference ?? null, orderRef: c.order?.reference ?? null, propertyName: c.property?.name ?? null,
    assignedName: c.assignee?.full_name || null, createdAt: c.created_at,
  }));
}

/** Contact-page messages, newest first. */
export async function loadInquiries(): Promise<AdminInquiryRow[]> {
  const sb = await createServerSupabase();
  const { data, error } = await sb.from("inquiries").select("id, name, phone, email, message, status, created_at").order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; name: string; phone: string | null; email: string | null; message: string; status: AdminInquiryRow["status"]; created_at: string }[])
    .map((q) => ({ id: q.id, name: q.name, phone: q.phone, email: q.email, message: q.message, status: q.status, createdAt: q.created_at }));
}

/** How many items each tab holds (inquiries: the new ones). */
export async function countSupport(): Promise<Record<SupportTab, number>> {
  const sb = await createServerSupabase();
  const head = { count: "exact" as const, head: true };
  const counts = await Promise.all(SUPPORT_TABS.map((t) => (t === "inquiries"
    ? sb.from("inquiries").select("id", head).eq("status", "new")
    : sb.from("complaints").select("id", head).eq("status", t)).then((r) => r.count ?? 0)));
  return Object.fromEntries(SUPPORT_TABS.map((t, i) => [t, counts[i]])) as Record<SupportTab, number>;
}
