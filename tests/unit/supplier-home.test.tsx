import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { StoreState, SetupChecklist } from "@/components/supplier/store-state";
import { supplierChecklist } from "@/lib/supplier/steps";

test.each([
  ["draft", null, "أكمل بيانات متجرك"],
  ["pending_review", null, "متجرك قيد المراجعة"],
  ["returned", "أضف السجل التجاري الصحيح", "أعاد فريق Jolt متجرك للتعديل"],
  ["approved", null, "متجرك معتمد"],
  ["suspended", "صور مضللة", "متجرك موقوف"],
] as const)("store state %s shows its card", (status, note, title) => {
  render(<StoreState status={status} note={note} />);
  expect(screen.getByText(title)).toBeInTheDocument();
  if (note) expect(screen.getByText(note)).toBeInTheDocument();
});

test("the checklist leads through profile, cities, terms, first product and first publish", () => {
  const items = supplierChecklist({ hasStore: true, missing: ["terms"], products: 1, published: 0 });
  expect(items.map((i) => [i.label, i.done])).toEqual([
    ["بيانات المنشأة", true], ["المدن والتوصيل", true], ["الشروط الافتراضية", false], ["أول منتج", true], ["أول نشر", false],
  ]);
  render(<SetupChecklist items={items} />);
  expect(screen.getByRole("link", { name: /الشروط الافتراضية/ })).toHaveAttribute("href", "/supplier/onboarding/terms");
});

test("without a store every item is open", () => {
  expect(supplierChecklist({ hasStore: false, missing: ["profile", "areas", "terms"], products: 0, published: 0 }).every((i) => !i.done)).toBe(true);
});

test("the home shows views, open inquiries and the ones waiting for a reply", async () => {
  const { EngagementStats } = await import("@/components/supplier/engagement-stats");
  render(<EngagementStats views={42} open={5} waiting={2} />);
  expect(screen.getByText("المشاهدات (30 يوماً)")).toBeInTheDocument();
  expect(screen.getByText("42")).toBeInTheDocument();
  expect(screen.getByText("استفسارات مفتوحة")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /بانتظار ردك/ })).toHaveAttribute("href", "/supplier/inbox?f=waiting");
});
