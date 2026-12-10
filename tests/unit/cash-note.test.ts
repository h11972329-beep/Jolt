import { describe, expect, it } from "vitest";
import { paidToOwnerNote } from "@/lib/payments/transfer";

describe("paidToOwnerNote", () => {
  it("is shown for a cash booking with no online payment", () => {
    expect(paidToOwnerNote({ showPayment: false, transfer: false })).toBe(true);
  });
  it("is hidden for a booking paid by bank transfer to Jolt", () => {
    expect(paidToOwnerNote({ showPayment: false, transfer: true })).toBe(false);
  });
  it("is hidden for a booking paid online", () => {
    expect(paidToOwnerNote({ showPayment: true, transfer: false })).toBe(false);
  });
});
