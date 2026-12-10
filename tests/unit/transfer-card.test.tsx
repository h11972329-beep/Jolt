import { render, screen } from "@testing-library/react";
import { TransferCard } from "@/components/payments/transfer-card";

const bank = { iban: "SA1236036036040788795786", beneficiary: "Ali", bankName: "بنك D360" };
const later = (m: number) => new Date(Date.now() + m * 60e3).toISOString();
const upload = async () => ({ ok: false });
const base = { bank, amount: 170000, reference: "BK-ABC123", holdUntil: later(10), respondBy: null, late: false, payment: null };

test("awaiting the receipt: Jolt's account, the amount, the reference and the upload", () => {
  const { container } = render(<TransferCard {...base} stage="awaiting_receipt" upload={upload} />);
  expect(screen.getByText("حوّل المبلغ ثم ارفع الإيصال")).toBeInTheDocument();
  expect(screen.getByText("SA1236036036040788795786")).toBeInTheDocument();
  expect(screen.getByText("Ali")).toBeInTheDocument();
  expect(screen.getByText("بنك D360")).toBeInTheDocument();
  expect(screen.getAllByText("1,700 ر.س").length).toBeGreaterThan(0);
  expect(screen.getByText("BK-ABC123")).toBeInTheDocument();
  expect(screen.getByText("اكتب الرقم المرجعي في ملاحظة التحويل")).toBeInTheDocument();
  expect(screen.getByText(/متبقي 10 دقائق/)).toBeInTheDocument();
  const input = container.querySelector('input[type="file"]')!;
  expect(input.getAttribute("accept")).toBe("application/pdf,image/jpeg,image/png,image/webp");
  expect(screen.getByRole("button", { name: "رفع الإيصال" })).toBeInTheDocument();
  expect(screen.queryByText("تم الحجز")).toBeNull();
});

test("awaiting the owner: received, waiting for the owner, not yet booked", () => {
  render(<TransferCard {...base} holdUntil={null} respondBy={later(25)} stage="awaiting_owner" />);
  expect(screen.getByText("تم استلام طلب الحجز")).toBeInTheDocument();
  expect(screen.getByText("بانتظار تأكيد المالك")).toBeInTheDocument();
  expect(screen.getByText(/يرد المالك خلال دقائق، وإن لم يرد يتأكد حجزك تلقائياً/)).toBeInTheDocument();
  expect(screen.queryByText("تم الحجز")).toBeNull();
  expect(screen.queryByRole("button", { name: "رفع الإيصال" })).toBeNull();
});

test("confirmed: «تم الحجز»", () => {
  render(<TransferCard {...base} holdUntil={null} stage="confirmed" />);
  expect(screen.getByText("تم الحجز")).toBeInTheDocument();
});

test("expired within 24 hours offers the late upload", () => {
  render(<TransferCard {...base} holdUntil={later(-30)} stage="expired" upload={upload} />);
  expect(screen.getByText("حوّلت بعد انتهاء المهلة؟ ارفع الإيصال لنعيد لك المبلغ.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفع الإيصال" })).toBeInTheDocument();
});

test("a late receipt says the money comes back in full", () => {
  render(<TransferCard {...base} holdUntil={later(-30)} stage="expired" late />);
  expect(screen.getByText("وصل إيصالك بعد انتهاء المهلة. سنتحقق من التحويل ونعيد لك المبلغ كاملاً.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "رفع الإيصال" })).toBeNull();
});
