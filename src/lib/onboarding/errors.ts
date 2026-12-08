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
