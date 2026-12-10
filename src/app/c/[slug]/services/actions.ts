"use server";
import { redirect } from "next/navigation";
import { createPublicSupabase } from "@/lib/supabase/public";
import { bookingErrorMessage } from "@/lib/booking/errors";
import { parseGuestEmail } from "@/lib/notifications/guest-email";
import { headers } from "next/headers";
import { clientIp, sendGuestCode } from "@/lib/notifications/guest-otp.server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { parseOtp } from "@/lib/booking/schemas";
import { orderErrorMessage } from "@/lib/orders/errors";
import { paymentsAvailable } from "@/lib/payments/available";
import { startPayment } from "@/lib/payments/service.server";
import { parseContact, parseOrderRequest, type OrderOtpState, type OrderState } from "@/lib/orders/schemas";

// Guest actions call the database as anon; every rule lives in the SECURITY DEFINER functions of 0020.
const UNAVAILABLE = "الخدمة غير متاحة الآن، حاول لاحقاً";

export async function sendOrderOtp(_prev: OrderOtpState, fd: FormData): Promise<OrderOtpState> {
  const contact = parseContact(fd);
  const email = parseGuestEmail(String(fd.get("email") ?? ""));
  if (!contact.ok || !email) {
    return { ok: false, errors: { ...(contact.ok ? {} : contact.errors), ...(email ? {} : { email: bookingErrorMessage("EMAIL_INVALID") }) } };
  }
  const order = parseOrderRequest(fd);
  if (!order.ok) return { ok: false, errors: order.errors };
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: UNAVAILABLE };
  const sent = await sendGuestCode(createAdminSupabase(), email, contact.data.phone, clientIp(await headers()));
  if (!sent.ok) return { ok: false, message: sent.message };
  return { ok: true, sentTo: sent.sentTo, sentAt: Date.now() };
}

export async function placeQrOrder(propertyId: string, _prev: OrderState, fd: FormData): Promise<OrderState> {
  const order = parseOrderRequest(fd);
  if (!order.ok) return { ok: false, errors: order.errors };
  const contact = parseContact(fd);
  if (!contact.ok) return { ok: false, errors: contact.errors };
  const code = parseOtp(String(fd.get("otp") ?? ""));
  if (!code) return { ok: false, errors: { otp: "أدخل الرمز المكوّن من 6 أرقام" } };
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: UNAVAILABLE };
  const { data, error } = await sb.rpc("create_service_order_qr", {
    p_property: propertyId, p_service: order.data.serviceId, p_at: order.data.at, p_method: order.data.method,
    p_name: contact.data.name, p_phone: contact.data.phone, p_code: code, p_notes: order.data.notes,
    p_online_ok: await paymentsAvailable(),
  });
  if (error) return { ok: false, message: orderErrorMessage(error.message) };
  const row = (data as { tracking_token: string | null; error: string | null; payment_required: boolean }[] | null)?.[0];
  if (!row || row.error || !row.tracking_token) {
    return row?.error?.startsWith("OTP_") ? { ok: false, errors: { otp: orderErrorMessage(row.error) } } : { ok: false, message: orderErrorMessage(row?.error) };
  }
  if (row.payment_required) {
    // Paid online: off to Moyasar; if the invoice cannot be created, the order page offers «ادفع الآن».
    const pay = await startPayment("service_order", row.tracking_token);
    if ("redirectUrl" in pay) redirect(pay.redirectUrl);
  }
  redirect(`/o/${row.tracking_token}`);
}
