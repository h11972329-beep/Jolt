import { receiptUploadOpen } from "@/lib/payments/transfer";

const now = Date.parse("2027-01-01T12:00:00Z");
const at = (min: number) => new Date(now + min * 60e3).toISOString();

test("open while the hold runs, closed once it passed", () => {
  expect(receiptUploadOpen({ status: "pending_payment", hold_expires_at: at(5) }, "initiated", now)).toBe(true);
  expect(receiptUploadOpen({ status: "pending_payment", hold_expires_at: at(-1) }, "initiated", now)).toBe(false);
});

test("expired: open for 24 hours before any receipt, then closed", () => {
  expect(receiptUploadOpen({ status: "expired", hold_expires_at: at(-60) }, "initiated", now)).toBe(true);
  expect(receiptUploadOpen({ status: "expired", hold_expires_at: at(-25 * 60) }, "initiated", now)).toBe(false);
  expect(receiptUploadOpen({ status: "expired", hold_expires_at: at(-60), transfer_late: true }, "receipt_review", now)).toBe(false);
});

test("closed in the owner's window and after", () => {
  expect(receiptUploadOpen({ status: "pending_approval", hold_expires_at: null }, "receipt_review", now)).toBe(false);
  expect(receiptUploadOpen({ status: "confirmed", hold_expires_at: null }, "receipt_review", now)).toBe(false);
});
