import { describe, expect, test } from "vitest";
import { DEFAULT_CATEGORIES, incomeExample, plansFromRows } from "@/lib/marketing-data";

describe("marketing data", () => {
  test("income example splits 300 SAR by the seeded rule", () => {
    expect(incomeExample()).toEqual({ total: 30000, provider: 22000, owner: 8000, platform: 0 });
  });

  test("income example always sums to the total", () => {
    const r = incomeExample(12345, [5000, 3333, 1667]);
    expect(r.provider + r.owner + r.platform).toBe(12345);
  });

  test("plans are sorted by sort_order and inactive ones dropped", () => {
    const plans = plansFromRows([
      { key: "premium", name: "بريميوم", description: null, price_monthly: 20000, features: {}, active: true, sort_order: 2 },
      { key: "old", name: "قديمة", description: null, price_monthly: 1, features: {}, active: false, sort_order: 0 },
      { key: "basic", name: "الأساسية", description: null, price_monthly: 15000, features: {}, active: true, sort_order: 1 },
    ]);
    expect(plans.map((p) => p.key)).toEqual(["basic", "premium"]);
  });

  test("default categories are the four seeded ones", () => {
    expect(DEFAULT_CATEGORIES.map((c) => c.key)).toEqual(["entertainment", "events", "beverage_carts", "sweets_machines"]);
  });
});
