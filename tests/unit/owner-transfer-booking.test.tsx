import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/app/owner/(manage)/bookings/actions", () => ({ decideBooking: vi.fn(async () => ({ ok: true })) }));
import { BookingDecision } from "@/components/owner/booking-decision";
import { BookingsList, type OwnerBookingRow } from "@/components/owner/bookings-list";
import { bookingPaymentLabel } from "@/lib/owner/booking-payment";
import { bookingErrorMessage } from "@/lib/booking/errors";

const at = (min: number) => new Date(Date.now() + min * 60e3).toISOString();

test("a bank-transfer rejection needs a reason that reaches the guest", () => {
  render(<BookingDecision bookingId="b1" status="pending_approval" paymentStatus="receipt_review" transfer cancelUntil={at(3000)} />);
  fireEvent.click(screen.getByRole("button", { name: /رفض/ }));
  expect(screen.getByLabelText("سبب الإلغاء (يصل للضيف)")).toBeRequired();
  const go = screen.getByRole("button", { name: "رفض الطلب" });
  expect(go).toBeDisabled();
  fireEvent.change(screen.getByLabelText("سبب الإلغاء (يصل للضيف)"), { target: { value: "  " } });
  expect(go).toBeDisabled();
  fireEvent.change(screen.getByLabelText("سبب الإلغاء (يصل للضيف)"), { target: { value: "صيانة طارئة" } });
  expect(go).toBeEnabled();
});

test("within 2 hours of check-in a bank-transfer booking cannot be cancelled", () => {
  render(<BookingDecision bookingId="b1" status="confirmed" paymentStatus="paid" transfer cancelUntil={at(-5)} />);
  expect(screen.queryByRole("button", { name: /إلغاء الحجز/ })).toBeNull();
  expect(screen.getByText("لا يمكن الإلغاء خلال الساعتين قبل موعد الدخول")).toBeInTheDocument();
});

test("without bank transfer the reason stays optional", () => {
  render(<BookingDecision bookingId="b1" status="pending_approval" paymentStatus="unpaid" />);
  fireEvent.click(screen.getByRole("button", { name: /رفض/ }));
  expect(screen.getByLabelText("ملاحظة للضيف (اختياري)")).not.toBeRequired();
  expect(screen.getByRole("button", { name: "رفض الطلب" })).toBeEnabled();
});

test("a transfer under review reads «الدفع قيد التحقق»", () => {
  expect(bookingPaymentLabel("receipt_review")).toBe("الدفع قيد التحقق");
});

test("the reason and the 2-hour limit have Arabic messages", () => {
  expect(bookingErrorMessage("REASON_REQUIRED")).toBe("اكتب سبب الإلغاء ليصل للضيف");
  expect(bookingErrorMessage("TOO_LATE_TO_CANCEL")).toBe("لا يمكن الإلغاء خلال الساعتين قبل موعد الدخول");
});

test("the list marks bank-transfer bookings in the owner's window", () => {
  const row: OwnerBookingRow = { id: "b1", reference: "BK-1", status: "pending_approval", checkIn: "2027-03-03T16:00", checkOut: "2027-03-05T12:00",
    nights: 2, total: 170000, guestName: "سارة", phone: "0555555555", source: "web", periodName: null, ownerRespondBy: at(20) };
  render(<BookingsList rows={[row, { ...row, id: "b2", ownerRespondBy: null }]} query="" />);
  expect(screen.getAllByText("تحويل بنكي")).toHaveLength(1);
  expect(screen.getByText(/متبقي 20 دقيقة|متبقي 19 دقيقة/)).toBeInTheDocument();
});

test("the owner can cancel until 2 hours before the Riyadh check-in", async () => {
  const { cancelUntil } = await import("@/lib/owner/booking-payment");
  expect(cancelUntil("2027-03-03T16:00")).toBe("2027-03-03T11:00:00.000Z");
});
