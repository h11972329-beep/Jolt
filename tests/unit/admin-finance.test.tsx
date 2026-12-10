import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { PayoutsQueue, type AdminPayout } from "@/components/admin/finance/payouts-queue";
import { RefundsQueue, type AdminRefund } from "@/components/admin/finance/refunds-queue";
import { BankAccountsQueue, type AdminBankAccount } from "@/components/admin/finance/bank-accounts-queue";
import { DisputesPanel } from "@/components/admin/finance/disputes-panel";
import { PaymentsTable, type AdminPayment } from "@/components/admin/finance/payments-table";

const act = vi.fn(async () => ({ ok: true }));
const at = "2026-12-01T10:00:00Z";

test("the payouts queue offers «اعتماد» then «تم التحويل» with a required reference", () => {
  const base: AdminPayout = { id: "p1", beneficiary: "شاليه النخيل", amount: 50_000, status: "pending", iban: "SA0380000000608010167519", bankReference: null, at, isTest: false };
  const { rerender } = render(<PayoutsQueue rows={[base]} act={act} />);
  expect(screen.getByRole("button", { name: "اعتماد" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "تم التحويل" })).toBeNull();
  rerender(<PayoutsQueue rows={[{ ...base, status: "approved" }]} act={act} />);
  expect(screen.queryByRole("button", { name: "اعتماد" })).toBeNull();
  expect(screen.getByRole("button", { name: "تم التحويل" })).toBeInTheDocument();
  expect(screen.getByLabelText("مرجع التحويل البنكي")).toBeRequired();
  expect(screen.getByRole("button", { name: "تعذّر التحويل" })).toBeInTheDocument();
});

test("failed refunds show «إعادة المحاولة»; manual refunds ask for a bank reference", () => {
  const rows: AdminRefund[] = [
    { id: "r1", paymentId: "pay1", reference: "PAY-1", amount: 10_000, reason: "guest_cancel", status: "failed", gateway: "moyasar", at, isTest: false },
    { id: "r2", paymentId: "pay2", reference: "PAY-2", amount: 5_000, reason: "owner_reject", status: "pending", gateway: "manual", at, isTest: false },
  ];
  render(<RefundsQueue rows={rows} retry={act} markManual={act} />);
  const [first, second] = screen.getAllByRole("listitem");
  expect(within(first).getByRole("button", { name: "إعادة المحاولة" })).toBeInTheDocument();
  expect(within(second).queryByRole("button", { name: "إعادة المحاولة" })).toBeNull();
  expect(within(second).getByLabelText("مرجع التحويل البنكي")).toBeRequired();
  expect(within(second).getByRole("button", { name: "تسجيل الاسترداد" })).toBeInTheDocument();
});

test("bank accounts in review show IBAN, name and a document link with «توثيق»/«رفض»", () => {
  const rows: AdminBankAccount[] = [{ id: "b1", holder: "مؤسسة الضيافة", holderType: "provider", bankName: "الراجحي",
    iban: "SA0380000000608010167519", beneficiaryName: "محمد علي", nationalIdLast4: "1234", docUrl: "https://example.test/doc.pdf" }];
  render(<BankAccountsQueue rows={rows} decide={act} />);
  expect(screen.getByText("SA0380000000608010167519")).toBeInTheDocument();
  expect(screen.getByText(/محمد علي/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /المستند/ })).toHaveAttribute("href", "https://example.test/doc.pdf");
  expect(screen.getByRole("button", { name: "توثيق" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفض" })).toBeInTheDocument();
});

test("disputes can be opened on a paid payment and resolved won/lost", () => {
  render(<DisputesPanel open={[{ id: "d1", reference: "PAY-9", amount: 30_000, notes: "اعتراض بطاقة", at, isTest: false }]}
    payable={[{ id: "pay9", reference: "PAY-10", amount: 20_000, isTest: false }]} openDispute={act} resolve={act} />);
  const opener = screen.getByRole("combobox", { name: "الدفعة" });
  expect(within(opener).getByRole("option", { name: /PAY-10/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "فتح اعتراض" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "كسب الاعتراض" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "خسارة الاعتراض" })).toBeInTheDocument();
});

test("test payments carry an «تجريبي» badge and are excluded from the totals", () => {
  const rows: AdminPayment[] = [
    { id: "1", reference: "PAY-A", purpose: "booking", gateway: "moyasar", status: "paid", amount: 100_000, fee: 2_000, isTest: false, at },
    { id: "2", reference: "PAY-B", purpose: "service_order", gateway: "moyasar", status: "paid", amount: 900_000, fee: 9_000, isTest: true, at },
    { id: "3", reference: "PAY-C", purpose: "booking", gateway: "moyasar", status: "initiated", amount: 50_000, fee: 0, isTest: false, at },
  ];
  render(<PaymentsTable rows={rows} />);
  expect(within(screen.getByText("PAY-B").closest("tr")!).getByText("تجريبي")).toBeInTheDocument();
  expect(within(screen.getByText("PAY-A").closest("tr")!).queryByText("تجريبي")).toBeNull();
  expect(screen.getByTestId("total-collected")).toHaveTextContent("1,000 ر.س");
  expect(screen.getByTestId("total-fees")).toHaveTextContent("20 ر.س");
});

test("a sandbox payment without a fee says so instead of a bare 0 ر.س; a real one keeps its fee", () => {
  const rows: AdminPayment[] = [
    { id: "1", reference: "PAY-T", purpose: "booking", gateway: "moyasar", status: "paid", amount: 170_000, fee: 0, isTest: true, at },
    { id: "2", reference: "PAY-R", purpose: "booking", gateway: "moyasar", status: "paid", amount: 100_000, fee: 2_000, isTest: false, at },
  ];
  render(<PaymentsTable rows={rows} />);
  expect(within(screen.getByText("PAY-T").closest("tr")!).getByText("لا رسوم في الاختبار")).toBeInTheDocument();
  expect(within(screen.getByText("PAY-R").closest("tr")!).getByText("20 ر.س")).toBeInTheDocument();
});

test("a rejected bank transfer shows the admin's reason, not a gateway mismatch", () => {
  render(<PaymentsTable rows={[{ id: "t1", reference: "PAY-T1", purpose: "booking", gateway: "bank_transfer", status: "failed", amount: 85000,
    fee: 0, isTest: true, at: "2026-12-10T05:00:00Z", note: "لم يصل التحويل إلى الحساب" }]} />);
  expect(screen.getByText("رُفض: لم يصل التحويل إلى الحساب")).toBeInTheDocument();
  expect(screen.queryByText("لا يطابق البوابة")).not.toBeInTheDocument();
});
