import { expect, test } from "vitest";
import { providerMoney } from "@/lib/orders/provider-money";

const snap = { owner_pct: 2667, platform_pct: 0, provider_pct: 7333 };
const base = { price: 30000, delivery_fee: 5000, total: 35000, commission_snapshot: snap };

test("a cash order: the provider collects the total in cash and owes the owner's and platform's share", () => {
  const m = providerMoney({ ...base, payment_method: "cash" });
  expect(m.rows.map((r) => [r.label, r.amount])).toEqual([
    ["الخدمة", 30000], ["التوصيل (لك كاملاً)", 5000], ["تستلم نقداً", 35000], ["حصة المالك والمنصة المستحقة عليك", 8001],
  ]);
  expect(m.completeNote).toContain("من المبلغ النقدي");
});

test("an online order: nothing is collected in cash; the provider's net share is paid out to their bank", () => {
  const m = providerMoney({ ...base, payment_method: "online" });
  const labels = m.rows.map((r) => r.label).join(" ");
  expect(labels).not.toContain("نقداً");
  expect(labels).not.toContain("المستحقة عليك");
  expect(m.rows.map((r) => [r.label, r.amount])).toEqual([
    ["الخدمة", 30000], ["التوصيل (لك كاملاً)", 5000], ["دفعه العميل إلكترونياً", 35000],
    ["حصة المالك والمنصة (تُخصم)", 8001], ["صافي حصتك (يُحوَّل لحسابك البنكي)", 26999],
  ]);
  expect(m.rows.at(-1)?.strong).toBe(true);
  expect(m.completeNote).not.toContain("النقدي");
  expect(m.completeNote).toContain("أرباحك");
});

test("an online order without a commission snapshot shows only what the guest paid", () => {
  const m = providerMoney({ ...base, commission_snapshot: null, payment_method: "online" });
  expect(m.rows.map((r) => r.label)).toEqual(["الخدمة", "التوصيل (لك كاملاً)", "دفعه العميل إلكترونياً"]);
});
