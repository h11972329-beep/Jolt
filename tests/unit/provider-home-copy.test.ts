import { providerHomeHint } from "@/lib/provider/steps";

test("the home hint tells a complete provider to submit, and others what is left", () => {
  expect(providerHomeHint(100)).toBe("اكتمل ملفك — أرسله للمراجعة من صفحة المراجعة.");
  expect(providerHomeHint(60)).toBe("اكتمل 60٪ — أكمل الخطوات الناقصة ثم أرسل للمراجعة.");
});
