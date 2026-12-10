import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { TransferReceiptsQueue, type AdminTransfer } from "@/components/admin/finance/transfer-receipts-queue";
import { RefundsQueue, type AdminRefund } from "@/components/admin/finance/refunds-queue";
import { financeErrorMessage } from "@/lib/admin/finance-errors";

const act = vi.fn(async () => ({ ok: true }));
const at = "2026-12-10T10:00:00Z";
const base: AdminTransfer = {
  paymentId: "p1", reference: "PAY-1", bookingReference: "BK-1", propertyName: "شاليه النخيل", guestName: "سارة", guestPhone: "0555555555",
  checkIn: "2026-12-20T16:00", due: 170000, bookingStatus: "confirmed", ownerNote: null, late: false,
  receiptUrl: "https://example.test/r.pdf", uploadedAt: at, isTest: false,
};

test("the queue lists receipts in the given order, with «إيصال متأخر» only on late ones", () => {
  render(<TransferReceiptsQueue rows={[base, { ...base, paymentId: "p2", bookingReference: "BK-2", late: true, bookingStatus: "expired" }]}
    confirm={act} reject={act} />);
  const [first, second] = screen.getAllByRole("listitem");
  expect(within(first).getByText("BK-1")).toBeInTheDocument();
  expect(within(first).queryByText("إيصال متأخر")).toBeNull();
  expect(within(second).getByText("إيصال متأخر")).toBeInTheDocument();
  expect(within(first).getByRole("link", { name: "عرض الإيصال" })).toHaveAttribute("href", "https://example.test/r.pdf");
});

test("confirming pre-fills the amount due in riyals; rejecting needs a reason", () => {
  render(<TransferReceiptsQueue rows={[base]} confirm={act} reject={act} />);
  expect(screen.getByLabelText("المبلغ المستلم (ر.س)")).toHaveValue("1700");
  expect(screen.getByLabelText("مرجع التحويل (اختياري)")).not.toBeRequired();
  expect(screen.getByRole("button", { name: "تأكيد الدفع" })).toBeInTheDocument();
  expect(screen.getByLabelText("سبب الرفض")).toBeRequired();
  expect(screen.getByRole("button", { name: "رفض" })).toBeInTheDocument();
});

test("the owner's refusal shows with its reason", () => {
  render(<TransferReceiptsQueue rows={[{ ...base, bookingStatus: "rejected", ownerNote: "صيانة" }]} confirm={act} reject={act} />);
  expect(screen.getByText("اعتذر المالك")).toBeInTheDocument();
  expect(screen.getByText(/صيانة/)).toBeInTheDocument();
});

test("a bank-transfer refund waits for the guest's IBAN, then shows it", () => {
  const r: AdminRefund = { id: "r1", paymentId: "p1", reference: "PAY-1", amount: 170000, reason: "owner_rejected", status: "pending",
    gateway: "bank_transfer", at, isTest: false, customerIban: null, customerName: null };
  const { rerender } = render(<RefundsQueue rows={[r]} retry={act} markManual={act} />);
  expect(screen.getByText("بانتظار آيبان الضيف")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تسجيل الاسترداد" })).toBeDisabled();
  expect(screen.getByText("رفض المالك")).toBeInTheDocument();
  rerender(<RefundsQueue rows={[{ ...r, customerIban: "SA0380000000608010167519", customerName: "سارة أحمد" }]} retry={act} markManual={act} />);
  expect(screen.getByText("SA0380000000608010167519")).toBeInTheDocument();
  expect(screen.getByText("سارة أحمد")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تسجيل الاسترداد" })).toBeEnabled();
});

test("transfer errors have admin messages", () => {
  expect(financeErrorMessage({ message: "NOT_IN_REVIEW" })).toBe("تمت مراجعة هذا الإيصال مسبقاً");
  expect(financeErrorMessage({ message: "IBAN_REQUIRED" })).toBe("لم يُدخل الضيف آيبانه بعد.");
});

test("final review: a refund waiting for the guest's IBAN shows the guest's phone to reach them", () => {
  const r: AdminRefund = { id: "r1", paymentId: "p1", reference: "PAY-1", amount: 1000, reason: "overpaid", status: "pending",
    gateway: "bank_transfer", at, isTest: false, customerIban: null, customerName: null, guestPhone: "0555555555" };
  render(<RefundsQueue rows={[r]} retry={act} markManual={act} />);
  expect(screen.getByText("0555555555")).toBeInTheDocument();
});
