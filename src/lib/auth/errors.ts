import { PASSWORD_RULE } from "@/lib/auth/schemas";

const ALREADY = "هذا البريد مسجل مسبقاً، سجّل الدخول بدلاً من ذلك";
const RATE = "محاولات كثيرة، حاول بعد قليل";

const BY_CODE: Record<string, string> = {
  invalid_credentials: "البريد أو كلمة المرور غير صحيحة",
  user_already_exists: ALREADY,
  email_exists: ALREADY,
  email_not_confirmed: "أكّد بريدك الإلكتروني أولاً من الرابط المرسل إليك",
  over_request_rate_limit: RATE,
  over_email_send_rate_limit: RATE,
  weak_password: PASSWORD_RULE,
  email_address_invalid: "البريد الإلكتروني غير صحيح",
  // Supabase's built-in mailer only reaches project members until a mail provider is set up.
  email_address_not_authorized: "تعذر إرسال رسالة التأكيد إلى هذا البريد، تواصل مع Jolt",
};

/** Maps a Supabase Auth error to Arabic copy. Raw (English) error text never reaches the page. */
export function authErrorMessage(err: { code?: string; message?: string; status?: number }): string {
  if (err.message?.includes("SIGNUP_CLOSED")) return "التسجيل مغلق حالياً";
  if (err.code && BY_CODE[err.code]) return BY_CODE[err.code];
  if (err.status === 429) return RATE;
  return "حدث خطأ غير متوقع، حاول مرة أخرى";
}
