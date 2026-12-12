import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { SubscriptionBanner } from "@/components/owner/subscription-banner";
import type { MySubscription } from "@/lib/owner/subscription";

const base: NonNullable<MySubscription> = { planKey: "premium", planName: "بريميوم", status: "trialing", periodEnd: "2026-12-26T00:00:00Z",
  daysLeft: 9, premium: true, pending: null, lastRejection: null };

test("during the trial it counts down and links to the subscription page", () => {
  render(<SubscriptionBanner sub={base} />);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/owner/subscription");
  expect(screen.getByText(/باقي 9 يوم على نهاية تجربتك المجانية/)).toBeTruthy();
});

test("an expired subscription is announced", () => {
  render(<SubscriptionBanner sub={{ ...base, status: "expired", daysLeft: 0, premium: false }} />);
  expect(screen.getByText(/انتهى اشتراكك/)).toBeTruthy();
});

test("a paid subscription is quiet until its last 3 days", () => {
  const { container, rerender } = render(<SubscriptionBanner sub={{ ...base, status: "active", daysLeft: 20 }} />);
  expect(container.innerHTML).toBe("");
  rerender(<SubscriptionBanner sub={{ ...base, status: "active", daysLeft: 2 }} />);
  expect(screen.getByRole("link")).toBeTruthy();
  rerender(<SubscriptionBanner sub={null} />);
  expect(container.innerHTML).toBe("");
});
