import type { StepKey } from "@/lib/onboarding/steps";

const INCOMPLETE: Record<string, { message: string; step: StepKey }> = {
  INCOMPLETE_DETAILS: { message: "أكمل بيانات الشاليه: الاسم والمدينة والعنوان والوصف", step: "details" },
  INCOMPLETE_FACILITIES: { message: "أدخل سعة الشاليه", step: "facilities" },
  INCOMPLETE_PHOTOS: { message: "أضف 3 صور على الأقل واختر صورة رئيسية", step: "photos" },
  INCOMPLETE_PRICING: { message: "أدخل السعر الأساسي أو فترات الحجز", step: "pricing" },
  INCOMPLETE_POLICIES: { message: "اختر سياسة الإلغاء وأدخل رقم الترخيص", step: "policies" },
  INCOMPLETE_PLAN: { message: "اختر خطة الاشتراك", step: "plan" },
};

/** Maps the database submit gate's error (migration 0011) to Arabic copy and the step to fix. */
export function submitErrorMessage(message: string | undefined): { message: string; step: StepKey | null } {
  const code = Object.keys(INCOMPLETE).find((k) => message?.includes(k));
  return code ? INCOMPLETE[code] : { message: "حدث خطأ غير متوقع، حاول مرة أخرى", step: null };
}

const CODES: Record<string, string> = {
  DAY_BOOKED: "يوجد حجز في هذا اليوم",
  MIN_PHOTOS: "يجب أن تبقى 3 صور على الأقل لشاليه قيد المراجعة أو نشط",
  SLUG_LOCKED: "لا يمكن تغيير الرابط بعد إرسال الشاليه للمراجعة",
  IMAGE_SET_MISMATCH: "تغيّرت الصور، أعدنا تحميلها",
  RANGE_TOO_LONG: "المدة المطلوبة طويلة جداً",
};

/** Arabic copy for a database error from the property-management RPCs and gates (0011–0013). */
export function dbErrorMessage(err: { code?: string; message?: string } | null | undefined): string {
  if (err?.code === "23P01") return "تتداخل مع فترة أخرى";
  const code = Object.keys(CODES).find((k) => err?.message?.includes(k));
  return code ? CODES[code] : submitErrorMessage(err?.message).message;
}
