import { expect, test } from "vitest";
import { submitErrorMessage } from "@/lib/onboarding/errors";

test.each([
  ["INCOMPLETE_DETAILS", "أكمل بيانات الشاليه: الاسم والمدينة والعنوان والوصف", "details"],
  ["INCOMPLETE_FACILITIES", "أدخل سعة الشاليه", "facilities"],
  ["INCOMPLETE_PHOTOS", "أضف 3 صور على الأقل واختر صورة رئيسية", "photos"],
  ["INCOMPLETE_PRICING", "أدخل السعر الأساسي أو فترات الحجز", "pricing"],
  ["INCOMPLETE_POLICIES", "اختر سياسة الإلغاء وأدخل رقم الترخيص", "policies"],
  ["INCOMPLETE_PLAN", "اختر خطة الاشتراك", "plan"],
])("%s", (code, message, step) => {
  expect(submitErrorMessage(`new row violates: ${code}`)).toEqual({ message, step });
});

test("unknown error", () => {
  expect(submitErrorMessage("boom")).toEqual({ message: "حدث خطأ غير متوقع، حاول مرة أخرى", step: null });
  expect(submitErrorMessage(undefined)).toEqual({ message: "حدث خطأ غير متوقع، حاول مرة أخرى", step: null });
});
