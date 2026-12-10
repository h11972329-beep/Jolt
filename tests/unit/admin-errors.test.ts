import { adminErrorMessage } from "@/lib/admin/errors";

test("admin error codes read in Arabic", () => {
  expect(adminErrorMessage({ message: "LICENSE_NOT_APPROVED" })).toBe("لا يمكن فتح الحجز قبل اعتماد الترخيص.");
  expect(adminErrorMessage({ message: "CANNOT_SUSPEND_SELF" })).toBe("لا يمكنك إيقاف حسابك.");
  expect(adminErrorMessage({ message: "PROTECTED_USER" })).toBe("لا يمكن إيقاف حساب مدير.");
  expect(adminErrorMessage({ message: "NOTE_REQUIRED" })).toBe("اكتب السبب (3 أحرف على الأقل).");
  expect(adminErrorMessage({ message: "RESOLUTION_REQUIRED" })).toBe("اكتب الرد على الشكوى (3 أحرف على الأقل).");
  expect(adminErrorMessage({ message: "TOO_MANY_OPEN" })).toBe("لديك ثلاث شكاوى مفتوحة، انتظر الرد عليها أولاً.");
  expect(adminErrorMessage({ message: "BAD_TRANSITION" })).toBe("تغيّرت الحالة، حدّث الصفحة وحاول مجدداً.");
  for (const code of ["NOT_FOUND", "SUBJECT_INVALID", "BODY_INVALID"]) expect(adminErrorMessage({ message: code })).not.toMatch(/تعذر/);
  expect(adminErrorMessage({ message: "boom" })).toBe("تعذر تنفيذ العملية، حاول مرة أخرى.");
  expect(adminErrorMessage(null)).toBe("تعذر تنفيذ العملية، حاول مرة أخرى.");
});
