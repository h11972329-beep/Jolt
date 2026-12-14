const MESSAGES: Record<string, string> = {
  NOT_FOUND: "لم نجد العنصر المطلوب، ربما حُذف أو انتهت صلاحيته.",
  BAD_TRANSITION: "تغيّرت الحالة، حدّث الصفحة وحاول مجدداً.",
  NOTE_REQUIRED: "اكتب السبب (3 أحرف على الأقل).",
  LICENSE_NOT_APPROVED: "لا يمكن فتح الحجز قبل اعتماد الترخيص.",
  CANNOT_SUSPEND_SELF: "لا يمكنك إيقاف حسابك.",
  PROTECTED_USER: "لا يمكن إيقاف حساب مدير.",
  SUBJECT_INVALID: "اكتب عنواناً من 3 إلى 120 حرفاً.",
  BODY_INVALID: "اكتب التفاصيل في 10 إلى 2000 حرف.",
  TOO_MANY_OPEN: "لديك ثلاث شكاوى مفتوحة، انتظر الرد عليها أولاً.",
  NAME_TAKEN: "يوجد قسم بهذا الاسم.",
  NAME_INVALID: "اكتب اسم القسم (2–60 حرفاً).",
  OFFER_OVERLAP: "يوجد عرض آخر فعّال من النوع نفسه في هذه الفترة.",
  RESOLUTION_REQUIRED: "اكتب الرد على الشكوى (3 أحرف على الأقل).",
};
const FALLBACK = "تعذر تنفيذ العملية، حاول مرة أخرى.";

/** Arabic copy for the coded errors the admin and support functions raise (0029, 0030). */
export function adminErrorMessage(e: { message?: string } | null): string {
  const code = Object.keys(MESSAGES).find((k) => e?.message?.includes(k));
  return code ? MESSAGES[code] : FALLBACK;
}
