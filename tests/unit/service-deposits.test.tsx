import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { parsePaymentMethods } from "@/lib/provider/schemas";
import { depositSettingsSchema, DEPOSIT_STATUS_LABEL } from "@/lib/payments/service-deposit";
import { ServiceDepositCard } from "@/components/payments/service-deposit-card";
import { ServiceDepositNotice } from "@/components/payments/service-deposit-notice";
import { PaymentMethodsForm } from "@/components/provider/payments-form";

test("provider methods: a deposit through Jolt means cash on arrival for the rest; not both cash modes", () => {
  expect(parsePaymentMethods({ deposit: true })).toEqual({ ok: true, data: { acceptsCash: true, acceptsOnline: false, depositRequired: true } });
  expect(parsePaymentMethods({ cash: true, online: true })).toEqual({ ok: true, data: { acceptsCash: true, acceptsOnline: true, depositRequired: false } });
  expect(parsePaymentMethods({ cash: true, deposit: true })).toEqual({ ok: false, errors: { methods: "اختر الكاش بدون عربون أو العربون عبر Jolt، لا الاثنين" } });
});

test("the provider sees the deposit choice with Jolt's amount", async () => {
  const save = vi.fn(async () => ({ ok: true }));
  render(<PaymentMethodsForm action={save} initial={{ acceptsCash: true, acceptsOnline: false, depositRequired: false }} depositAmount={5000} />);
  const box = screen.getByRole("checkbox", { name: /عربون عبر Jolt/ });
  expect(screen.getByText(/50/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /^كاش عند الوصول/ }));
  fireEvent.click(box);
  fireEvent.submit(box.closest("form")!);
  await waitFor(() => expect(save).toHaveBeenCalled());
  const fd = (save.mock.calls[0] as unknown as [unknown, FormData])[1];
  expect(fd.getAll("method")).toEqual(["deposit"]);
});

test("Jolt's deposit settings: amount in riyals, Saudi IBAN", () => {
  expect(depositSettingsSchema.parse({ active: "on", amount: "٥٠", iban: "sa12 3603 6036 0407 8879 5786", beneficiary: " Ali ", bank: "بنك D360" }))
    .toEqual({ active: true, amount: 5000, iban: "SA1236036036040788795786", beneficiary: "Ali", bank: "بنك D360" });
  expect(depositSettingsSchema.safeParse({ amount: "0", iban: "SA1236036036040788795786", beneficiary: "Ali", bank: "بنك" }).success).toBe(false);
  expect(DEPOSIT_STATUS_LABEL.refund_requested).toBe("طلب استرداد");
});

const d = { amount: 5000, total: 35000, status: "awaiting_receipt" as const, receipt: false, receiptAt: null, confirmed: false,
  account: { iban: "SA1236036036040788795786", beneficiary: "Ali", bank: "بنك D360" }, lateAfter: "2027-01-01T12:00:00Z",
  canReport: false, refundReason: null, adminNote: null };

test("the guest sees Jolt's account, the deposit, the rest on arrival, and uploads the receipt", () => {
  render(<ServiceDepositCard d={d} upload={vi.fn(async () => ({ ok: true }))} report={vi.fn(async () => ({ ok: true }))} />);
  expect(screen.getByText("SA1236036036040788795786")).toBeInTheDocument();
  expect(screen.getByText(/300/)).toBeInTheDocument();
  expect(screen.getByText(/تضمن Jolt/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفع الإيصال" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /اطلب استرداد/ })).toBeNull();
});

test("late over an hour: the guest asks for the refund; refunded shows it", async () => {
  const report = vi.fn(async () => ({ ok: true }));
  const { rerender } = render(<ServiceDepositCard d={{ ...d, status: "received" as const, receipt: true, account: null, canReport: true }} report={report} />);
  fireEvent.click(screen.getByRole("button", { name: /اطلب استرداد العربون/ }));
  await waitFor(() => expect(report).toHaveBeenCalled());
  rerender(<ServiceDepositCard d={{ ...d, status: "refunded" as const, receipt: true, account: null }} />);
  expect(screen.getByText(/أعادت Jolt العربون/)).toBeInTheDocument();
});

test("before ordering, the guest is told which services ask for a deposit", () => {
  const { container } = render(<ServiceDepositNotice items={[]} />);
  expect(container).toBeEmptyDOMElement();
  render(<ServiceDepositNotice items={[{ name: "عربة قهوة مختصة", amount: 5000 }]} />);
  expect(screen.getByText(/عربة قهوة مختصة/)).toBeInTheDocument();
  expect(screen.getByText(/حساب Jolt/)).toBeInTheDocument();
});

import { DepositSettingsForm, DepositQueueRow } from "@/components/admin/deposit-admin";

const row = { orderId: "o1", reference: "SRV-1", orderStatus: "rejected", service: "عربة قهوة", provider: "قهوتنا", guest: "سارة",
  phone: "0500000000", scheduledAt: "2027-01-01T12:00:00Z", arrivedAt: null, total: 35000, amount: 5000, status: "refund_due" as const,
  receiptPath: "service-deposits/x/1.jpg", receiptAt: "2027-01-01T10:00:00Z", confirmedAt: null, refundReason: null, adminNote: null };

test("admin: confirm the receipt first; a refund needs it", async () => {
  const act = vi.fn(async () => ({ ok: true }));
  const { rerender } = render(<DepositQueueRow row={row} receiptUrl="https://x/r.jpg" act={act} />);
  expect(screen.getByRole("link", { name: "عرض الإيصال" })).toHaveAttribute("href", "https://x/r.jpg");
  expect(screen.queryByRole("button", { name: "أُعيد للعميل" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "تأكيد وصول المبلغ" }));
  await waitFor(() => expect(act).toHaveBeenCalled());
  const fd = (act.mock.calls[0] as unknown as [unknown, FormData])[1];
  expect(Object.fromEntries(fd)).toMatchObject({ order: "o1", action: "confirm" });
  rerender(<DepositQueueRow row={{ ...row, confirmedAt: "2027-01-01T11:00:00Z" }} receiptUrl={null} act={act} />);
  expect(screen.getByRole("button", { name: "أُعيد للعميل" })).toBeInTheDocument();
});

test("admin: Jolt's deposit settings are shown in riyals", () => {
  render(<DepositSettingsForm action={vi.fn(async () => ({ ok: true }))} initial={{ active: true, amount: 5000, iban: "SA1236036036040788795786", beneficiary: "Ali", bank: "بنك D360" }} />);
  expect(screen.getByLabelText("مبلغ العربون (ريال)")).toHaveValue("50");
  expect(screen.getByLabelText("الآيبان")).toHaveValue("SA1236036036040788795786");
});
