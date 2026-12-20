"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { bookingErrorMessage } from "@/lib/booking/errors";
import { runPendingRefunds } from "@/lib/payments/service.server";
import { parseGuest, parseSelection } from "@/lib/booking/schemas";

export type DecisionResult = { ok: true } | { ok: false; message: string };

export async function decideBooking(bookingId: string, decision: "confirm" | "reject" | "cancel", note: string): Promise<DecisionResult> {
  await requireRole("owner");
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("owner_decide_booking", { p_booking: bookingId, p_decision: decision, p_note: note.trim() || null });
  if (error) return { ok: false, message: bookingErrorMessage(error.message) };
  // A rejection or cancellation of a paid booking queues a refund: send it now (errors wait for the next run).
  if (decision !== "confirm") await runPendingRefunds().catch(() => undefined);
  revalidatePath("/owner", "layout");
  return { ok: true };
}

export type ManualState = { ok: boolean; message?: string; errors?: Record<string, string>; values?: Record<string, string> };

export async function createManualBooking(propertyId: string, _prev: ManualState, fd: FormData): Promise<ManualState> {
  await requireRole("owner");
  const values = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
  const sb = await createServerSupabase();
  const { data: prop } = await sb.from("properties").select("id, max_guests").eq("id", propertyId).maybeSingle();
  if (!prop) return { ok: false, message: bookingErrorMessage("NOT_FOUND"), values };
  const sel = parseSelection(fd);
  const guest = parseGuest(fd, prop.max_guests ?? 1);
  if (!sel.ok || !guest.ok) return { ok: false, errors: { ...(sel.ok ? {} : sel.errors), ...(guest.ok ? {} : guest.errors) } as Record<string, string>, values };
  const { data, error } = await sb.rpc("owner_create_booking", {
    p_property: propertyId, p_check_in: sel.data.checkIn, p_check_out: sel.data.checkOut, p_period: sel.data.periodId,
    p_name: guest.data.name, p_phone: guest.data.phone, p_guests: guest.data.guests, p_notes: guest.data.notes,
  });
  if (error || !data) return { ok: false, message: bookingErrorMessage(error?.message), values };
  revalidatePath("/owner", "layout");
  redirect(`/owner/bookings/${data as string}?p=${propertyId}`);
}

/** The owner saw the guest's transfer (deposit or whole amount) arrive in their account. */
export async function verifyDeposit(bookingId: string): Promise<void> {
  await requireRole("owner");
  const sb = await createServerSupabase();
  await sb.rpc("owner_verify_deposit", { p_booking: bookingId });
  revalidatePath("/owner", "layout");
}
