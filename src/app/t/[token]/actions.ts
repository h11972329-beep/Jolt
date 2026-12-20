"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createPublicSupabase } from "@/lib/supabase/public";
import { orderErrorMessage } from "@/lib/orders/errors";
import { bookingErrorMessage } from "@/lib/booking/errors";
import { paymentsAvailable } from "@/lib/payments/available";
import { refreshTarget, startPayment } from "@/lib/payments/service.server";
import { parseOrderRequest, type OrderState } from "@/lib/orders/schemas";
import type { PayState } from "@/components/payments/payment-card";
import type { CancelState } from "@/components/payments/cancel-booking";
import type { UploadState } from "@/components/payments/transfer-card";
import { submitReceipt } from "@/lib/payments/bank-transfer.server";
import { submitDepositReceipt } from "@/lib/payments/deposit.server";
import { fileGuestComplaintFor } from "@/lib/support/support.server";
import type { ComplaintState } from "@/lib/support/schemas";
import { parseRefundIban, type RefundIbanState } from "@/lib/payments/refund-iban";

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

/** The guest's bank-transfer receipt (within the hold, or late within 24 hours). */
export async function uploadReceipt(token: string, _prev: UploadState, fd: FormData): Promise<UploadState> {
  const file = fd.get("receipt");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "اختر ملف الإيصال" };
  const r = await submitReceipt(token, file);
  if (!r.ok) return { ok: false, message: r.error };
  redirect(`/t/${token}`);
}

/** Where a bank-transfer refund is sent (anon RPC, the token is the key). */
export async function saveRefundIban(token: string, _prev: RefundIbanState, fd: FormData): Promise<RefundIbanState> {
  const parsed = parseRefundIban(fd);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const sb = createPublicSupabase();
  if (!sb) return { ok: false, message: "الخدمة غير متاحة الآن، حاول لاحقاً" };
  const { error } = await sb.rpc("guest_set_refund_iban", { p_token: token, p_iban: parsed.iban, p_name: parsed.name });
  if (error) {
    return { ok: false, message: error.message.includes("NO_REFUND_DUE") ? "لا يوجد مبلغ مستحق الاسترداد لهذا الحجز." : "تعذّر الحفظ، حاول مرة أخرى." };
  }
  return { ok: true };
}

/** A complaint from the guest's booking link. */
export async function fileGuestComplaint(token: string, _prev: ComplaintState, fd: FormData): Promise<ComplaintState> {
  const r = await fileGuestComplaintFor(token, fd);
  if (r.ok) revalidatePath(`/t/${encodeURIComponent(token)}`);
  return r;
}

/** The receipt of the deposit the guest transferred to the owner's own account. */
export async function uploadDepositReceipt(token: string, _prev: UploadState, fd: FormData): Promise<UploadState> {
  const file = fd.get("receipt");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "اختر ملف الإيصال" };
  const r = await submitDepositReceipt(token, file);
  if (!r.ok) return { ok: false, message: r.error };
  redirect(`/t/${token}`);
}
