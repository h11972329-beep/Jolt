// Arabic for the message codes the partner-pricing RPCs (0041–0042) raise to owners and suppliers.
const MESSAGES: Record<string, string> = {
  NO_ACCESS: "هذا القسم متاح للمشتركين في باقة تشمل أسعار شركاء Jolt",
  NOT_FOUND: "المنتج غير متاح",
  CITY_NOT_SERVED: "المورد لا يخدم هذه المدينة",
  INQUIRY_LOCKED: "لم يعد هذا المنتج متاحاً، لا يمكن إرسال رسائل جديدة",
  MESSAGE_EMPTY: "اكتب رسالتك أو أرفق ملفاً",
  MESSAGE_TOO_LONG: "الرسالة أطول من 2000 حرف",
  TOO_MANY_FILES: "يمكن إرفاق 5 ملفات كحد أقصى",
  FILE_INVALID: "الملف يجب أن يكون صورة أو PDF حتى 10 ميجابايت",
  FILE_MISSING: "تعذّر رفع المرفقات، حاول مرة أخرى.",
  RATE_LIMITED: "أرسلت رسائل كثيرة، حاول بعد قليل",
};
export const PARTNER_FALLBACK = "تعذّر تنفيذ الطلب، حاول مرة أخرى";

export function partnerErrorMessage(raw: string): string {
  const code = Object.keys(MESSAGES).find((k) => raw.includes(k));
  return code ? MESSAGES[code] : PARTNER_FALLBACK;
}
