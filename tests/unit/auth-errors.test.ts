import { expect, test } from "vitest";
import { authErrorMessage } from "@/lib/auth/errors";

test.each([
  [{ code: "invalid_credentials" }, "البريد أو كلمة المرور غير صحيحة"],
  [{ code: "user_already_exists" }, "هذا البريد مسجل مسبقاً، سجّل الدخول بدلاً من ذلك"],
  [{ code: "email_exists" }, "هذا البريد مسجل مسبقاً، سجّل الدخول بدلاً من ذلك"],
  [{ code: "email_not_confirmed" }, "أكّد بريدك الإلكتروني أولاً من الرابط المرسل إليك"],
  [{ code: "over_request_rate_limit" }, "محاولات كثيرة، حاول بعد قليل"],
  [{ code: "over_email_send_rate_limit" }, "محاولات كثيرة، حاول بعد قليل"],
  [{ status: 429, message: "Too many" }, "محاولات كثيرة، حاول بعد قليل"],
  [{ code: "weak_password" }, "كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي حرفاً ورقماً"],
  [{ code: "unexpected_failure", message: "Database error saving new user: SIGNUP_CLOSED" }, "التسجيل مغلق حالياً"],
  [{ code: "email_address_invalid" }, "البريد الإلكتروني غير صحيح"],
  [{ code: "email_address_not_authorized" }, "تعذر إرسال رسالة التأكيد إلى هذا البريد، تواصل مع Jolt"],
  [{ message: "Something English broke" }, "حدث خطأ غير متوقع، حاول مرة أخرى"],
  [{}, "حدث خطأ غير متوقع، حاول مرة أخرى"],
])("%j → %s", (err, msg) => {
  expect(authErrorMessage(err)).toBe(msg);
});
