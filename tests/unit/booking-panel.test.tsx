import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { formatSAR } from "@/lib/money";

const quoteStay = vi.fn();
const sendOtpAction = vi.fn();
const submitRequestAction = vi.fn();
vi.mock("@/app/c/[slug]/actions", () => ({
  quoteStay: (...a: unknown[]) => quoteStay(...a),
  sendOtpAction: (...a: unknown[]) => sendOtpAction(...a),
  submitRequestAction: (...a: unknown[]) => submitRequestAction(...a),
}));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { BookingPanel, type PanelProps } from "@/components/booking/booking-panel";

const days = Object.fromEntries(["2027-03-03", "2027-03-04", "2027-03-05"].map((d) => [d, { price: 85000, available: true, minNights: 1 }]));
const base: PanelProps = {
  propertyId: "p1", mode: "live", unit: "night", maxGuests: 8, periods: [],
  ym: "2027-03", grid: [[null, null, null, "2027-03-03", "2027-03-04", "2027-03-05", null]], days, prevHref: null, nextHref: null,
};

async function pickTwoNights() {
  fireEvent.click(screen.getByRole("button", { name: /^3 / }));
  fireEvent.click(screen.getByRole("button", { name: /^5 / }));
  await waitFor(() => expect(quoteStay).toHaveBeenCalled());
}

beforeEach(() => {
  vi.clearAllMocks();
  quoteStay.mockResolvedValue({ ok: true, nights: 2, subtotal: 170000 });
});

test("preview mode prices the stay but has no guest form", async () => {
  render(<BookingPanel {...base} mode="preview" />);
  await pickTwoNights();
  expect(await screen.findByText(formatSAR(170000))).toBeInTheDocument();
  expect(screen.queryByLabelText("الاسم")).toBeNull();
  expect(screen.getByText("الحجز غير مفعّل بعد — هذه معاينة")).toBeInTheDocument();
});

test("the quote is asked with the chosen dates and shows the server total", async () => {
  render(<BookingPanel {...base} />);
  await pickTwoNights();
  expect(quoteStay).toHaveBeenCalledWith("p1", { checkIn: "2027-03-03", checkOut: "2027-03-05", periodId: null });
  expect(await screen.findByText(formatSAR(170000))).toBeInTheDocument();
  expect(screen.getByText("ليلتان")).toBeInTheDocument();
});

test("a refused quote shows its message", async () => {
  quoteStay.mockResolvedValue({ ok: false, message: "بعض الأيام المختارة غير متاحة" });
  render(<BookingPanel {...base} />);
  await pickTwoNights();
  expect(await screen.findByRole("alert")).toHaveTextContent("بعض الأيام المختارة غير متاحة");
});

test("the code field appears only after the code is sent; typed details survive a failed request", async () => {
  sendOtpAction.mockResolvedValue({ ok: true, sentTo: "s•••@example.com", sentAt: Date.now() });
  submitRequestAction.mockResolvedValue({ ok: false, message: "الرمز غير صحيح" });
  render(<BookingPanel {...base} />);
  await pickTwoNights();
  fireEvent.change(screen.getByLabelText("الاسم"), { target: { value: "سارة" } });
  fireEvent.change(screen.getByLabelText("رقم الجوال"), { target: { value: "0501234567" } });
  expect(screen.queryByLabelText("رمز التحقق")).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" })); });
  const otp = await screen.findByLabelText("رمز التحقق");
  expect(screen.getByText(/s•••@example.com/)).toBeInTheDocument();
  fireEvent.change(otp, { target: { value: "000000" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "أرسل طلب الحجز" })); });
  expect(await screen.findByText("الرمز غير صحيح")).toBeInTheDocument();
  expect(screen.getByLabelText("الاسم")).toHaveValue("سارة");
  expect(screen.getByLabelText("رقم الجوال")).toHaveValue("0501234567");
});

test("a failed resend keeps the code field, so the code already received can still be typed", async () => {
  sendOtpAction
    .mockResolvedValueOnce({ ok: true, sentTo: "s•••@example.com", sentAt: Date.now() - 120000 })
    .mockResolvedValueOnce({ ok: false, message: "طلبت رموزاً كثيرة، حاول بعد قليل" });
  render(<BookingPanel {...base} />);
  await pickTwoNights();
  fireEvent.change(screen.getByLabelText("الاسم"), { target: { value: "سارة" } });
  fireEvent.change(screen.getByLabelText("رقم الجوال"), { target: { value: "0501234567" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" })); });
  const resend = await screen.findByRole("button", { name: "إعادة إرسال الرمز" }, { timeout: 3000 });
  await act(async () => { fireEvent.click(resend); });
  expect(await screen.findByText("طلبت رموزاً كثيرة، حاول بعد قليل")).toBeInTheDocument();
  expect(screen.getByLabelText("رمز التحقق")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "أرسل طلب الحجز" })).toBeInTheDocument();
});

test("each field error is shown once, not twice", async () => {
  sendOtpAction.mockResolvedValue({ ok: false, errors: { name: "اكتب اسمك", phone: "رقم جوال سعودي يبدأ بـ 05" } });
  render(<BookingPanel {...base} />);
  await pickTwoNights();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" })); });
  expect(await screen.findAllByText("اكتب اسمك")).toHaveLength(1);
  expect(screen.getAllByText("رقم جوال سعودي يبدأ بـ 05")).toHaveLength(1);
});

test("the booking panel says «متابعة للدفع» when payment is required", async () => {
  sendOtpAction.mockResolvedValue({ ok: true, sentTo: "s•••@example.com", sentAt: Date.now() });
  render(<BookingPanel {...base} payOnline bookingMode="instant" />);
  await pickTwoNights();
  fireEvent.change(await screen.findByLabelText("الاسم"), { target: { value: "سارة" } });
  fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" }));
  expect(await screen.findByRole("button", { name: "متابعة للدفع" })).toBeInTheDocument();
  expect(screen.getByText(/يتأكد حجزك فور الدفع/)).toBeInTheDocument();
});

test("by bank transfer the panel explains the transfer and the owner's confirmation", async () => {
  sendOtpAction.mockResolvedValue({ ok: true, sentTo: "s•••@example.com", sentAt: Date.now() });
  render(<BookingPanel {...base} payOnline bankTransfer bookingMode="instant" />);
  await pickTwoNights();
  fireEvent.change(await screen.findByLabelText("الاسم"), { target: { value: "سارة" } });
  fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" }));
  expect(await screen.findByRole("button", { name: "متابعة للدفع" })).toBeInTheDocument();
  expect(screen.getByText("تحوّل المبلغ إلى حساب Jolt البنكي وترفع الإيصال خلال 10 دقائق، ثم يؤكد المالك حجزك.")).toBeInTheDocument();
});

test("the code goes to the guest's email; the phone is for contact only, and an email error shows on its field", async () => {
  sendOtpAction.mockResolvedValue({ ok: false, errors: { email: "اكتب بريداً إلكترونياً صحيحاً" } });
  render(<BookingPanel {...base} />);
  await pickTwoNights();
  const email = screen.getByLabelText("البريد الإلكتروني");
  expect(email).toHaveAttribute("type", "email");
  expect(email).toHaveAttribute("name", "email");
  expect(screen.getByText(/للتواصل فقط/)).toBeInTheDocument();
  expect(screen.getByText(/يصلك عليه رمز التحقق/)).toBeInTheDocument();
  fireEvent.change(email, { target: { value: "sara@example" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" })); });
  expect(await screen.findAllByText("اكتب بريداً إلكترونياً صحيحاً")).toHaveLength(1);
  expect(screen.getByLabelText("البريد الإلكتروني")).toHaveValue("sara@example");
});
