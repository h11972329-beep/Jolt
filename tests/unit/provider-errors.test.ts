import { expect, test } from "vitest";
import { providerErrorMessage } from "@/lib/provider/errors";

test.each([
  ["INCOMPLETE", "أكمل الخطوات المطلوبة قبل الإرسال"],
  ["PLAN_REQUIRED", "ربط الخدمات متاح في خطة بريميوم"],
  ["NOT_IN_CITY", "هذه الخدمة لا تغطي مدينة شاليهك"],
  ["SERVICE_UNAVAILABLE", "الخدمة غير متاحة حالياً"],
  ["NO_IMAGES", "أضف صورة واحدة للخدمة على الأقل"],
  ["NOTE_REQUIRED", "اكتب سبباً واضحاً للمورد"],
  ["BAD_TRANSITION", "لا يمكن تنفيذ هذا الإجراء على حالته الحالية"],
  ["ADMIN_ONLY_FIELD", "هذا التعديل من صلاحية فريق Jolt"],
])("%s", (code, text) => {
  expect(providerErrorMessage({ message: code })).toBe(text);
});

test("unknown errors get a generic message", () => {
  expect(providerErrorMessage({ code: "XX000", message: "boom" })).toBe("تعذر الحفظ، حاول مرة أخرى");
  expect(providerErrorMessage(null)).toBe("تعذر الحفظ، حاول مرة أخرى");
});
