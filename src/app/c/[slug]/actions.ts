"use server";
import { redirect } from "next/navigation";
import { createPublicSupabase } from "@/lib/supabase/public";
import { bookingErrorMessage } from "@/lib/booking/errors";
import { parseGuestEmail } from "@/lib/notifications/guest-email";
import { headers } from "next/headers";
import { clientIp, sendGuestCode } from "@/lib/notifications/guest-otp.server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { parseGuest, parseOtp, parseSelection, type Selection } from "@/lib/booking/schemas";
import { bookingPayMode } from "@/lib/payments/available";
import { openBankTransfer } from "@/lib/payments/bank-transfer.server";
import { startPayment } from "@/lib/payments/service.server";
import { loadPayOptions, setPayMethod } from "@/lib/payments/deposit.server";
import { availableMethods, type PayMethod } from "@/lib/payments/deposit";

// Guest actions call the database as anon: every rule (visibility, gates, prices, OTP, limits) lives in the
// SECURITY DEFINER functions of 0015, so these actions only shape input and translate errors.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNAVAILABLE = "الخدمة غير متاحة الآن، حاول لاحقاً";

export type QuoteResult = { ok: true; nights: number; subtotal: number } | { ok: false; message: string };

export async function quoteStay(propertyId: string, sel: Selection): Promise<QuoteResult> {
  if (!UUID.test(propertyId) || !DATE.test(sel.checkIn) || (sel.checkOut !== null && !DATE.test(sel.checkOut))
      || (sel.periodId !== null && !UUID.test(sel.periodId))) {
    return { ok: false, message: bookingErrorMessage("DATES_INVALID") };
  }
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: UNAVAILABLE };
  const { data, error } = await sb.rpc("quote_stay", {
    p_property: propertyId, p_check_in: sel.checkIn, p_check_out: sel.checkOut, p_period: sel.periodId,
  });
  const row = (data as { nights: number; subtotal: number }[] | null)?.[0];
  if (error || !row) return { ok: false, message: bookingErrorMessage(error?.message) };
  return { ok: true, nights: row.nights, subtotal: Number(row.subtotal) };
}

type Field = "name" | "email" | "phone" | "guests" | "notes" | "otp" | "check_in" | "check_out" | "period_id";
export type OtpState = { ok: boolean; sentTo?: string; sentAt?: number; message?: string; errors?: Partial<Record<Field | "form", string>> };
export type RequestState = { ok: boolean; message?: string; errors?: Partial<Record<Field | "form", string>> };

/** Capacity of a bookable chalet (anon sees active ones only), or null. */
async function maxGuestsOf(sb: NonNullable<ReturnType<typeof createPublicSupabase>>, propertyId: string): Promise<number | null> {
  if (!UUID.test(propertyId)) return null;
  const { data } = await sb.from("properties").select("max_guests").eq("id", propertyId).maybeSingle();
  return data ? (data.max_guests ?? 1) : null;
}

export async function sendOtpAction(propertyId: string, _prev: OtpState, fd: FormData): Promise<OtpState> {
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: UNAVAILABLE };
  const max = await maxGuestsOf(sb, propertyId);
  if (max === null) return { ok: false, message: bookingErrorMessage("BOOKINGS_CLOSED") };
  const guest = parseGuest(fd, max);
  const email = parseGuestEmail(String(fd.get("email") ?? ""));
  if (!guest.ok || !email) {
    return { ok: false, errors: { ...(guest.ok ? {} : guest.errors), ...(email ? {} : { email: bookingErrorMessage("EMAIL_INVALID") }) } };
  }
  const sent = await sendGuestCode(createAdminSupabase(), email, guest.data.phone, clientIp(await headers()));
  if (!sent.ok) return { ok: false, message: sent.message };
  return { ok: true, sentTo: sent.sentTo, sentAt: Date.now() };
}

export async function submitRequestAction(propertyId: string, _prev: RequestState, fd: FormData): Promise<RequestState> {
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: UNAVAILABLE };
  const sel = parseSelection(fd);
  if (!sel.ok) return { ok: false, errors: sel.errors, message: Object.values(sel.errors)[0] };
  const max = await maxGuestsOf(sb, propertyId);
  if (max === null) return { ok: false, message: bookingErrorMessage("BOOKINGS_CLOSED") };
  const guest = parseGuest(fd, max);
  if (!guest.ok) return { ok: false, errors: guest.errors };
  const code = parseOtp(String(fd.get("otp") ?? ""));
  if (!code) return { ok: false, errors: { otp: "أدخل الرمز المكوّن من 6 أرقام" } };
  const mode = await bookingPayMode();
  // The guest's method must be one this chalet offers now; platform (online) only while Jolt's payments are on.
  const methods = availableMethods(await loadPayOptions(propertyId), mode !== null);
  const asked = String(fd.get("pay_method") ?? "") as PayMethod;
  const method: PayMethod = methods.includes(asked) ? asked : methods[0];
  const online = method === "platform";
  const { data, error } = await sb.rpc("create_booking_request", {
    p_property: propertyId, p_check_in: sel.data.checkIn, p_check_out: sel.data.checkOut, p_period: sel.data.periodId,
    p_name: guest.data.name, p_phone: guest.data.phone, p_code: code, p_guests: guest.data.guests, p_notes: guest.data.notes,
    p_online: online,
  });
  const row = (data as { reference: string | null; tracking_token: string | null; error: string | null; payment_required: boolean }[] | null)?.[0];
  if (error) return { ok: false, message: bookingErrorMessage(error.message) };
  if (!row || row.error || !row.tracking_token) return { ok: false, message: bookingErrorMessage(row?.error) };
  await setPayMethod(row.tracking_token, method);
  if (row.payment_required && mode === "bank_transfer") {
    // The 10-minute hold starts now; the tracking page shows Jolt's account and takes the receipt.
    await openBankTransfer(row.tracking_token);
  } else if (row.payment_required) {
    // The hold is made; off to Moyasar. If the invoice cannot be created, the tracking page offers «ادفع الآن».
    const pay = await startPayment("booking", row.tracking_token);
    if ("redirectUrl" in pay) redirect(pay.redirectUrl);
  }
  redirect(`/t/${row.tracking_token}`);
}
