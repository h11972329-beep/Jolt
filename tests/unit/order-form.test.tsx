import { fireEvent, render, screen } from "@testing-library/react";
import { OrderForm } from "@/components/orders/order-form";
import type { GuestService } from "@/lib/orders/data.server";

vi.mock("server-only", () => ({}));

const svc: GuestService = {
  service_id: "0f8fad5b-d9cb-469f-a165-70867728950e", category_id: 4, category_name: "آلات الحلويات والضيافة", name: "آلة آيسكريم",
  description: null, price: 30000, rental_duration_minutes: 180, delivery_fee: 5000, travel_minutes: 40, images: [],
  accepts_cash: true, accepts_online: true,
};
const place = async () => ({ ok: false });
const otp = async () => ({ ok: false });
const base = { today: "2027-03-03", dateMin: "2027-03-03", dateMax: "2027-03-17", place };

test("cash is the only usable method; online shows «قريباً»; the total adds the delivery fee", () => {
  render(<OrderForm service={svc} mode="qr" sendOtp={otp} {...base} />);
  expect(screen.getByLabelText(/نقداً/)).toBeChecked();
  expect(screen.getByLabelText(/دفع إلكتروني/)).toBeDisabled();
  expect(screen.getByText(/قريباً/)).toBeInTheDocument();
  expect(screen.getByText("350 ر.س")).toBeInTheDocument();
});

test("a provider without cash shows why it cannot be ordered yet", () => {
  render(<OrderForm service={{ ...svc, accepts_cash: false }} mode="qr" sendOtp={otp} {...base} />);
  expect(screen.getByText("هذه الخدمة تقبل الدفع الإلكتروني فقط، وهو متاح قريباً")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /أرسل/ })).toBeNull();
});

test("the QR path asks for name, phone and a code; the booking path does not", () => {
  const { unmount } = render(<OrderForm service={svc} mode="qr" sendOtp={otp} {...base} />);
  expect(screen.getByLabelText("الاسم")).toBeInTheDocument();
  expect(screen.getByLabelText("رقم الجوال")).toBeInTheDocument();
  expect(screen.getByLabelText("البريد الإلكتروني")).toHaveAttribute("type", "email");
  expect(screen.getByText(/للتواصل فقط/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "أرسل رمز التحقق" })).toBeInTheDocument();
  unmount();
  render(<OrderForm service={svc} mode="booking" {...base} />);
  expect(screen.queryByLabelText("الاسم")).toBeNull();
  expect(screen.queryByLabelText("البريد الإلكتروني")).toBeNull();
  expect(screen.getByRole("button", { name: "أرسل الطلب" })).toBeInTheDocument();
});

test("«الآن» is offered only for today", () => {
  render(<OrderForm service={svc} mode="booking" {...base} />);
  expect(screen.getByRole("option", { name: "الآن" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("التاريخ"), { target: { value: "2027-03-05" } });
  expect(screen.queryByRole("option", { name: "الآن" })).toBeNull();
});

test("each field error is shown once, not twice", async () => {
  const bad = async () => ({ ok: false, errors: { name: "اكتب اسمك", phone: "رقم جوال سعودي يبدأ بـ 05" } });
  render(<OrderForm service={svc} mode="qr" sendOtp={bad} {...base} />);
  fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" }));
  expect(await screen.findAllByText("اكتب اسمك")).toHaveLength(1);
  expect(screen.getAllByText("رقم جوال سعودي يبدأ بـ 05")).toHaveLength(1);
});

test("the order form lets online be chosen only when online payments are available", () => {
  const { unmount } = render(<OrderForm service={svc} mode="booking" onlineAvailable {...base} />);
  const online = screen.getByLabelText(/دفع إلكتروني/);
  expect(online).toBeEnabled();
  expect(screen.queryByText(/قريباً/)).toBeNull();
  fireEvent.click(online);
  expect(screen.getByRole("button", { name: "متابعة للدفع" })).toBeInTheDocument();
  unmount();
  render(<OrderForm service={{ ...svc, accepts_cash: false }} mode="booking" onlineAvailable {...base} />);
  expect(screen.getByLabelText(/دفع إلكتروني/)).toBeChecked();
  expect(screen.queryByLabelText(/نقداً/)).toBeNull();
});

test("after sending, the QR form says where the code went", async () => {
  const sent = async () => ({ ok: true, sentTo: "s•••@example.com", sentAt: Date.now() });
  render(<OrderForm service={svc} mode="qr" sendOtp={sent} {...base} />);
  fireEvent.click(screen.getByRole("button", { name: "أرسل رمز التحقق" }));
  expect(await screen.findByText(/s•••@example.com/)).toBeInTheDocument();
});
