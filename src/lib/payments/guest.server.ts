import "server-only";
import { createPublicSupabase } from "@/lib/supabase/public";
import type { PaymentSummary } from "./copy";
import type { CancelPreview } from "@/components/payments/cancel-booking";

const TOKEN = /^[0-9a-f]{48}$/;

/** The latest payment of a booking or order, as its guest may see it (anon RPC; the token is the key). */
export async function loadPaymentSummary(token: string): Promise<PaymentSummary | null> {
  if (!TOKEN.test(token)) return null;
  const sb = createPublicSupabase();
  if (!sb) return null;
  const { data } = await sb.rpc("payment_for_target", { p_token: token });
  if (!data) return null;
  const p = data as PaymentSummary;
  return { ...p, amount: Number(p.amount), refunded: Number(p.refunded) };
}

/** What cancelling a paid booking now would refund (R6), or null when it cannot be cancelled. */
export async function loadCancelPreview(token: string): Promise<CancelPreview | null> {
  if (!TOKEN.test(token)) return null;
  const sb = createPublicSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc("guest_cancel_booking", { p_token: token, p_confirm: false });
  if (error || !data) return null;
  const p = data as CancelPreview;
  return { pct: Number(p.pct), refund: Number(p.refund), paid: Number(p.paid) };
}
