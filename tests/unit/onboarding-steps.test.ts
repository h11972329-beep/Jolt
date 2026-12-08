import { describe, expect, test } from "vitest";
import { STEPS, completedSteps, nextStep, progressFor, type PropertySnapshot } from "@/lib/onboarding/steps";

const empty: PropertySnapshot = {
  name: "", cityId: null, address: null, description: null, maxGuests: null, imageCount: 0, hasCover: false,
  bookingUnit: "night", hasBasePrice: false, periodCount: 0, cancellationPolicyId: null, licenseNumber: null,
  selectedPlanId: null, hasBankAccount: false,
};
const details = { name: "شاليه الورد", cityId: 1, address: "حي النرجس", description: "وصف" };
const done: PropertySnapshot = {
  ...empty, ...details, maxGuests: 10, imageCount: 3, hasCover: true, hasBasePrice: true,
  cancellationPolicyId: "p", licenseNumber: "L1", selectedPlanId: "plan",
};

describe("steps", () => {
  test("seven steps with the exact titles, payments optional", () => {
    expect(STEPS.map((s) => s.title)).toEqual(["بيانات الشاليه", "المرافق", "الصور", "الأسعار والأوقات", "السياسات", "الخطة", "المدفوعات"]);
    expect(STEPS.filter((s) => !s.required).map((s) => s.key)).toEqual(["payments"]);
  });
  test("details + facilities + photos done → 50", () => {
    expect(progressFor({ ...empty, ...details, maxGuests: 5, imageCount: 3, hasCover: true })).toBe(50);
  });
  test("all six required done → 100 without payments", () => {
    expect(progressFor(done)).toBe(100);
    expect(completedSteps(done).has("payments")).toBe(false);
  });
  test("photos need 3 images and a cover", () => {
    expect(completedSteps({ ...done, imageCount: 2 }).has("photos")).toBe(false);
    expect(completedSteps({ ...done, hasCover: false }).has("photos")).toBe(false);
  });
  test("period unit needs a period, not a base price", () => {
    expect(completedSteps({ ...done, bookingUnit: "period" }).has("pricing")).toBe(false);
    expect(completedSteps({ ...done, bookingUnit: "period", hasBasePrice: false, periodCount: 1 }).has("pricing")).toBe(true);
  });
  test("blank details are not complete", () => {
    expect(completedSteps({ ...done, description: "  " }).has("details")).toBe(false);
  });
  test("nextStep", () => {
    expect(nextStep("details")).toBe("facilities");
    expect(nextStep("payments")).toBeNull();
  });
});
