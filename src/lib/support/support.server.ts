import "server-only";
import { createPublicSupabase } from "@/lib/supabase/public";
import { createServerSupabase } from "@/lib/supabase/server";
import { adminErrorMessage } from "@/lib/admin/errors";
import { parseComplaint, type ComplaintState } from "@/lib/support/schemas";
import type { ComplaintRow } from "@/components/support/complaints-list";

type Raw = { id: string; subject: string; status: ComplaintRow["status"]; resolution: string | null; created_at: string };
const toRow = (c: Raw): ComplaintRow => ({ id: c.id, subject: c.subject, status: c.status, resolution: c.resolution, createdAt: c.created_at });

/** Complaints a guest filed from this booking or order link. */
export async function loadGuestComplaints(token: string): Promise<ComplaintRow[]> {
  const sb = createPublicSupabase();
  if (!sb) return [];
  const { data } = await sb.rpc("guest_complaints", { p_token: token } as never);
  return ((data ?? []) as Raw[]).map(toRow);
}

/** A guest's complaint, identified by the tracking token. */
export async function fileGuestComplaintFor(token: string, fd: FormData): Promise<ComplaintState> {
  const c = parseComplaint(fd);
  if (!c.ok) return { ok: false, errors: c.errors };
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: "الخدمة غير متاحة الآن، حاول لاحقاً" };
  const { error } = await sb.rpc("guest_file_complaint", { p_token: token, p_subject: c.data.subject, p_body: c.data.body } as never);
  return error ? { ok: false, message: adminErrorMessage(error) } : { ok: true };
}

/** The signed-in owner's or provider's own complaints. */
export async function loadMyComplaints(): Promise<ComplaintRow[]> {
  const sb = await createServerSupabase();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return [];
  const { data } = await sb.from("complaints").select("id, subject, status, resolution, created_at")
    .eq("reporter_user_id", user.id).order("created_at", { ascending: false }).limit(50);
  return ((data ?? []) as Raw[]).map(toRow);
}

/** A complaint from the signed-in owner or provider. */
export async function fileMyComplaint(fd: FormData): Promise<ComplaintState> {
  const c = parseComplaint(fd);
  if (!c.ok) return { ok: false, errors: c.errors };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("file_complaint", { p_subject: c.data.subject, p_body: c.data.body } as never);
  return error ? { ok: false, message: adminErrorMessage(error) } : { ok: true };
}
