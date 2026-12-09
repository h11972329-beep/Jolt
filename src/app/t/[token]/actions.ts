"use server";
import { redirect } from "next/navigation";
import { createPublicSupabase } from "@/lib/supabase/public";
import { orderErrorMessage } from "@/lib/orders/errors";
import { bookingErrorMessage } from "@/lib/booking/errors";
import { paymentsAvailable } from "@/lib/payments/available";
import { refreshTarget, startPayment } from "@/lib/payments/service.server";
import { parseOrderRequest, type OrderState } from "@/lib/orders/schemas";
import type { PayState } from "@/components/payments/payment-card";
import type { CancelState } from "@/components/payments/cancel-booking";

/** An extra service ordered from the booking link: the booking token stands for the guest's identity. */
export async function placeBookingOrder(bookingToken: string, _prev: OrderState, fd: FormData): Promise<OrderState> {
  const order = parseOrderRequest(fd);
  if (!order.ok) return { ok: false, errors: order.errors };
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: "الخدمة غير متاحة الآن، حاول لاحقاً" };
  const { data, error } = await sb.rpc("create_service_order_booking", {
    p_booking_token: bookingToken, p_service: order.data.serviceId, p_at: order.data.at, p_method: order.data.method, p_notes: order.data.notes,
    p_online_ok: await paymentsAvailable(),
  });
  if (error) return { ok: false, message: orderErrorMessage(error.message) };
  const row = (data as { tracking_token: string; payment_required: boolean }[] | null)?.[0];
  if (!row) return { ok: false, message: orderErrorMessage(null) };
  if (row.payment_required) {
    // Paid online: off to Moyasar; if the invoice cannot be created, the order page offers «ادفع الآن».
    const pay = await startPayment("service_order", row.tracking_token);
    if ("redirectUrl" in pay) redirect(pay.redirectUrl);
  }
  redirect(`/o/${row.tracking_token}`);
}

/** «ادفع الآن» for a booking held for payment. */
export async function payBooking(token: string): Promise<PayState> {
  const pay = await startPayment("booking", token);
  if ("redirectUrl" in pay) redirect(pay.redirectUrl);
  return { ok: false, message: pay.error };
}

/** The guest cancels a paid booking (R6); the policy refund is requested and sent at once. */
export async function cancelBooking(token: string): Promise<CancelState> {
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: "الخدمة غير متاحة الآن، حاول لاحقاً" };
  const { error } = await sb.rpc("guest_cancel_booking", { p_token: token, p_confirm: true });
  if (error) return { ok: false, message: bookingErrorMessage(error.message) };
  await refreshTarget("booking", token);
  redirect(`/t/${token}`);
}
