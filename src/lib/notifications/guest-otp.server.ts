import "server-only";
import { bookingErrorMessage } from "@/lib/booking/errors";
import { deliverNow } from "@/lib/notifications/deliver.server";
import { maskEmail } from "@/lib/notifications/guest-email";

type Rpc = { rpc(fn: "request_email_otp", args: { p_email: string; p_phone: string }): PromiseLike<{ data: unknown; error: { message: string } | null }> };
export type SendCodeResult = { ok: true; sentTo: string } | { ok: false; message: string };

/**
 * Queues a verification code for the guest's email (checked later by phone, as before) and sends it now,
 * so the guest is not waiting for the scheduler. A send that is merely slow is left to the scheduler.
 */
export async function sendGuestCode(sb: Rpc, email: string, phone: string): Promise<SendCodeResult> {
  const { data, error } = await sb.rpc("request_email_otp", { p_email: email, p_phone: phone });
  if (error || typeof data !== "string") return { ok: false, message: bookingErrorMessage(error?.message) };
  const outcome = await deliverNow(data);
  if (outcome?.status === "failed") return { ok: false, message: "تعذّر إرسال الرمز إلى بريدك، تأكد منه وحاول مجدداً" };
  if (outcome?.status === "skipped" && process.env.APP_ENV === "production") {
    return { ok: false, message: "إرسال الرموز غير متاح الآن، حاول لاحقاً" };
  }
  return { ok: true, sentTo: maskEmail(email) };
}
