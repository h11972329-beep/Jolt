import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { SubscriptionPanel } from "@/components/owner/subscription-panel";
import type { MySubscription } from "@/lib/owner/subscription";
import { formatSAR } from "@/lib/money";

const act = async () => ({ ok: true });
const plans = [
  { key: "basic", name: "أساسي", price: 15000, premium: false },
  { key: "premium", name: "بريميوم", price: 20000, premium: true },
];
const bank = { iban: "SA1236036036040788795786", beneficiary: "Ali", bankName: "بنك D360" };
const base: NonNullable<MySubscription> = { planKey: "premium", planName: "بريميوم", status: "trialing", periodEnd: "2026-12-26T00:00:00Z",
  daysLeft: 9, premium: true, pending: null, lastRejection: null };
const panel = (sub: MySubscription) => render(<SubscriptionPanel sub={sub} plans={plans} bank={bank} choose={act} upload={act} />);

test("the status line follows the subscription", () => {
  const { rerender } = panel(base);
  expect(screen.getByText("أنت في الفترة التجريبية — باقي 9 يوم")).toBeTruthy();
  rerender(<SubscriptionPanel sub={{ ...base, status: "active" }} plans={plans} bank={bank} choose={act} upload={act} />);
  expect(screen.getByText(/اشتراكك فعّال حتى/)).toBeTruthy();
  rerender(<SubscriptionPanel sub={{ ...base, status: "expired", premium: false }} plans={plans} bank={bank} choose={act} upload={act} />);
  expect(screen.getByText("انتهى اشتراكك — الخدمات الإضافية متوقفة")).toBeTruthy();
  rerender(<SubscriptionPanel sub={null} plans={plans} bank={bank} choose={act} upload={act} />);
  expect(screen.getByText("تبدأ فترتك التجريبية المجانية (14 يوماً) فور اعتماد أول شاليه لك")).toBeTruthy();
});

test("two plans, premium highlighted, basic says it has no extra services", () => {
  panel(base);
  expect(screen.getByText("الأكثر ربحاً")).toBeTruthy();
  expect(screen.getByText("تفتح لك سوق الخدمات وتزيد أرباحك")).toBeTruthy();
  expect(screen.getByText(/لا تشمل الخدمات الإضافية/)).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /اختر/ })).toHaveLength(2);
});

test("an opened transfer shows the account, amount, reference and the upload form", () => {
  panel({ ...base, pending: { paymentId: "p1", planKey: "premium", amount: 20000, reference: "SUB-ABC123", status: "initiated" } });
  expect(screen.getByText("SA1236036036040788795786")).toBeTruthy();
  expect(screen.getAllByText(formatSAR(20000)).length).toBeGreaterThan(0);
  expect(screen.getByText("SUB-ABC123")).toBeTruthy();
  expect(screen.getByText("اكتب الرقم المرجعي في ملاحظة التحويل")).toBeTruthy();
  expect(screen.getByRole("button", { name: /رفع الإيصال/ })).toBeTruthy();
});

test("a receipt under review says so; a rejected one shows the reason", () => {
  const { rerender } = panel({ ...base, pending: { paymentId: "p1", planKey: "premium", amount: 20000, reference: "SUB-ABC123", status: "receipt_review" } });
  expect(screen.getByText("إيصالك قيد المراجعة، سنبلغك فور التأكيد")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /رفع الإيصال/ })).toBeNull();
  rerender(<SubscriptionPanel sub={{ ...base, lastRejection: "المبلغ ناقص" }} plans={plans} bank={bank} choose={act} upload={act} />);
  expect(screen.getByText("رُفض الإيصال السابق: المبلغ ناقص")).toBeTruthy();
});

test("while premium is live, choosing basic warns that services stop on confirmation", () => {
  const warn = "الخدمات تتوقف فور التأكيد حتى لو بقيت أيام من اشتراكك المميز";
  const { rerender } = panel({ ...base, status: "active" });
  expect(screen.getByText(new RegExp(warn))).toBeTruthy();
  rerender(<SubscriptionPanel sub={{ ...base, status: "active", pending: { paymentId: "p1", planKey: "basic", amount: 15000, reference: "SUB-B", status: "initiated" } }}
    plans={plans} bank={bank} choose={act} upload={act} />);
  expect(screen.getAllByText(new RegExp(warn)).length).toBe(2);
});
