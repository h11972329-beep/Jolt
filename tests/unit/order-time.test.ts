import { etaDeadline, formatRemaining, remainingMs } from "@/lib/orders/time";

test("remaining time never goes negative", () => {
  const now = Date.parse("2027-03-03T09:00:00Z");
  expect(remainingMs("2027-03-03T09:14:05Z", now)).toBe(14 * 60e3 + 5e3);
  expect(remainingMs("2027-03-03T08:00:00Z", now)).toBe(0);
});

test("format is mm:ss under an hour and h:mm:ss above", () => {
  expect(formatRemaining(14 * 60e3 + 5e3)).toBe("14:05");
  expect(formatRemaining(0)).toBe("00:00");
  expect(formatRemaining(3600e3 + 61e3)).toBe("1:01:01");
  expect(formatRemaining(999)).toBe("00:00");
});

test("the ETA deadline starts when the provider is on the way", () => {
  expect(etaDeadline({ on_the_way_at: null, eta_minutes: 40 })).toBeNull();
  expect(etaDeadline({ on_the_way_at: "2027-03-03T09:00:00Z", eta_minutes: null })).toBeNull();
  expect(etaDeadline({ on_the_way_at: "2027-03-03T09:00:00Z", eta_minutes: 40 })?.toISOString()).toBe("2027-03-03T09:40:00.000Z");
});
