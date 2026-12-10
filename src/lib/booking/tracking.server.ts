import "server-only";
import { createPublicSupabase } from "@/lib/supabase/public";
import type { RefundRule } from "@/lib/booking/stay";
import type { BookingStatus } from "@/lib/status";

export type Tracking = {
  reference: string; status: BookingStatus; payment_status: string; hold_expires_at: string | null; booking_mode: "instant" | "request";
  created_at: string; check_in: string; check_out: string; nights: number; total: number;
  guests_count: number | null; guest_name: string | null; owner_note: string | null; owner_phone: string | null;
  cancellation_rules: RefundRule[] | null;
  /** Bank transfer (0028): the end of the owner's window, the gateway of the live payment, a late receipt, an IBAN due. */
  owner_respond_by?: string | null; payment_gateway?: string | null; transfer_late?: boolean; refund_iban_needed?: boolean;
  property: { name: string; slug: string; address: string | null; lat: number | null; lng: number | null; check_in_time: string | null; check_out_time: string | null };
};

/** The one booking behind a tracking link (anon RPC; the token is the only key). */
export async function loadTracking(token: string): Promise<Tracking | null> {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  const sb = createPublicSupabase();
  if (!sb) return null;
  const { data } = await sb.rpc("booking_by_token", { p_token: token });
  return (data as Tracking | null) ?? null;
}
