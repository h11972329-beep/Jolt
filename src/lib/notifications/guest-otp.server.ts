import "server-only";
import { bookingErrorMessage } from "@/lib/booking/errors";
import { deliverNow } from "@/lib/notifications/deliver.server";
import { maskEmail } from "@/lib/notifications/guest-email";

type Rpc = { rpc(fn: "request_email_otp", args: { p_email: string; p_phone: string; p_ip: string | null }): PromiseLike<{ data: unknown; error: { message: string } | null }> };

/** The visitor's address as the host's proxy reports it, for the per-address limit on codes. */
export function clientIp(h: Headers): string | null {
  const first = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || h.get("x-real-ip")?.trim() || null;
}
export type SendCodeResult = { ok: true; sentTo: string } | { ok: false; message: string };

/**
 * Called with the service-role client: only the server may ask for codes (limits per email, phone, IP and hour).
 * Queues a verification code for the guest's email (checked later by phone, as before) and sends it now,
 * so the guest is not waiting for the scheduler. A send that is merely slow is left to the scheduler.
 */
export async function sendGuestCode(sb: Rpc, email: string, phone: string, ip: string | null): Promise<SendCodeResult> {
  const { data, error } = await sb.rpc("request_email_otp", { p_email: email, p_phone: phone, p_ip: ip });
  if (error || typeof data !== "string") return { ok: false, message: bookingErrorMessage(error?.message) };
  const outcome = await deliverNow(data);
  if (outcome?.status === "failed") return { ok: false, message: "تعذّر إرسال الرمز إلى بريدك، تأكد منه وحاول مجدداً" };
  if (outcome?.status === "skipped" && process.env.APP_ENV === "production") {
    return { ok: false, message: "إرسال الرموز غير متاح الآن، حاول لاحقاً" };
  }
  return { ok: true, sentTo: maskEmail(email) };
}
