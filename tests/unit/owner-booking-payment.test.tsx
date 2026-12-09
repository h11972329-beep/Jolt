import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/owner/(manage)/bookings/actions", () => ({ decideBooking: vi.fn(async () => ({ ok: true })) }));
import { BookingDecision } from "@/components/owner/booking-decision";
import { bookingPaymentLabel } from "@/lib/owner/booking-payment";

const dialogText = (button: string) => {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(button) }));
  return screen.getByRole("dialog").textContent ?? "";
};

test("a paid request: accepting does not ask the owner to agree on payment, rejecting says the guest is refunded", () => {
  render(<BookingDecision bookingId="b1" status="pending_approval" paymentStatus="paid" />);
  const confirm = dialogText("قبول الحجز");
  expect(confirm).not.toContain("اتفق معه على طريقة الدفع");
  expect(confirm).toContain("دفع الضيف");
  fireEvent.click(screen.getByRole("button", { name: "تراجع" }));
  expect(dialogText("رفض")).toContain("يُعاد للضيف المبلغ المدفوع كاملاً");
});

test("cancelling a paid confirmed booking says the guest is refunded in full", () => {
  render(<BookingDecision bookingId="b1" status="confirmed" paymentStatus="paid" />);
  const t = dialogText("إلغاء الحجز");
  expect(t).toContain("يُعاد للضيف المبلغ المدفوع كاملاً");
  expect(t).not.toContain("بالاتفاق معه");
});

test("an unpaid request keeps the pay-by-agreement wording", () => {
  render(<BookingDecision bookingId="b1" status="pending_approval" paymentStatus="unpaid" />);
  expect(dialogText("قبول الحجز")).toContain("اتفق معه على طريقة الدفع");
});

test("the booking's payment as the owner sees it", () => {
  expect(bookingPaymentLabel("unpaid")).toBe("لم يُدفع عبر المنصة");
  expect(bookingPaymentLabel("paid")).toBe("مدفوع عبر المنصة");
  expect(bookingPaymentLabel("partially_refunded")).toBe("مسترد جزئياً");
  expect(bookingPaymentLabel("refunded")).toBe("مسترد للضيف");
});
