import { expect, test } from "vitest";
import { PROVIDER_STEPS, canSubmit, providerProgress, providerStage } from "@/lib/provider/steps";

const none = { business: false, coverage: false, payments: false, services: false, bank: false };

test("steps in order, bank optional", () => {
  expect(PROVIDER_STEPS.map((s) => [s.key, s.title, s.required])).toEqual([
    ["business", "بيانات المنشأة", true], ["coverage", "المدن والتغطية", true], ["services", "الخدمات", true],
    ["payments", "طرق الدفع", true], ["bank", "الحساب البنكي", false],
  ]);
});

test("progress counts required steps only", () => {
  expect(providerProgress(none)).toBe(0);
  expect(providerProgress({ ...none, business: true, coverage: true, bank: true })).toBe(50);
  expect(providerProgress({ business: true, coverage: true, payments: true, services: true, bank: false })).toBe(100);
});

test("canSubmit needs every required step", () => {
  expect(canSubmit({ business: true, coverage: true, payments: true, services: false, bank: true })).toBe(false);
  expect(canSubmit({ business: true, coverage: true, payments: true, services: true, bank: false })).toBe(true);
});

test("stage from status and submission", () => {
  expect(providerStage(null)).toBe("draft");
  expect(providerStage({ status: "pending", submittedAt: null })).toBe("draft");
  expect(providerStage({ status: "pending", submittedAt: "2026-12-09T10:00:00Z" })).toBe("in_review");
  expect(providerStage({ status: "approved", submittedAt: null })).toBe("approved");
  expect(providerStage({ status: "suspended", submittedAt: null })).toBe("suspended");
});
