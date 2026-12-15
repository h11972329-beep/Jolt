import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PAYMENT_METHOD_LABEL, formatIban, paymentSettingsSchema, payoutSchema } from "@/lib/purchases/payments";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { PaymentSettingsForm } from "@/components/supplier/payment-settings-form";
import { PayoutForm } from "@/components/supplier/payout-form";
import { PayoutReview } from "@/components/admin/payout-review";
import { notificationText } from "@/lib/notifications/templates";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const action = vi.fn(async () => ({ ok: true }));
const adminAction = vi.fn(async () => ({ ok: true, message: "تم", at: 1 }));
const empty = { iban: null, beneficiary: null, bankName: null, paymentLink: null };
const raha = { iban: "SA0380000000608010167519", beneficiary: "مصنع الراحة", bankName: "بنك الراجحي", paymentLink: "https://pay.example.com/raha" };

test("labels and error codes are in Arabic", () => {
  expect(PAYMENT_METHOD_LABEL).toEqual({
    bank_transfer: "تحويل بنكي", payment_link: "دفع إلكتروني", cash_on_delivery: "الدفع عند الاستلام", deposit: "دفع عربون",
  });
  expect(purchaseErrorMessage("PRICE_CHANGED")).toMatch(/تغيّر السعر/);
  expect(purchaseErrorMessage("IBAN_INVALID")).toMatch(/الآيبان/);
  expect(purchaseErrorMessage("something else")).toBe("تعذّر تنفيذ الطلب، حاول مرة أخرى");
});

test("payout schema normalises the IBAN and refuses a bad link", () => {
  const ok = payoutSchema.safeParse({ iban: "sa03 8000 0000 6080 1016 7519", beneficiary: "مصنع الراحة", bank_name: "بنك الراجحي", payment_link: "" });
  expect(ok.success && ok.data.iban).toBe("SA0380000000608010167519");
  expect(payoutSchema.safeParse({ iban: "", beneficiary: "", bank_name: "", payment_link: "http://pay.example.com" }).success).toBe(false);
  expect(payoutSchema.safeParse({ iban: "SA03", beneficiary: "x", bank_name: "y", payment_link: "" }).success).toBe(false);
  expect(payoutSchema.safeParse({ iban: "", beneficiary: "", bank_name: "", payment_link: "" }).success).toBe(false);
  expect(formatIban("SA0380000000608010167519")).toBe("SA03 8000 0000 6080 1016 7519");
});

test("payment settings schema needs a method and a 10–90 deposit with prepayment", () => {
  expect(paymentSettingsSchema.safeParse({ bank_transfer: false, payment_link: false, cash_on_delivery: false, deposit: false }).success).toBe(false);
  expect(paymentSettingsSchema.safeParse({ bank_transfer: true, payment_link: false, cash_on_delivery: false, deposit: true, deposit_pct: 95 }).success).toBe(false);
  expect(paymentSettingsSchema.safeParse({ bank_transfer: false, payment_link: false, cash_on_delivery: true, deposit: true, deposit_pct: 30 }).success).toBe(false);
  expect(paymentSettingsSchema.safeParse({ bank_transfer: true, payment_link: false, cash_on_delivery: true, deposit: true, deposit_pct: 30 }).success).toBe(true);
});

test("the method form shows each method as a switch and the deposit percent", () => {
  render(<PaymentSettingsForm action={action} initial={{ bank_transfer: true, payment_link: false, cash_on_delivery: true, deposit: true }} depositPct={30} />);
  expect(screen.getByRole("switch", { name: /تحويل بنكي/ })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByRole("switch", { name: /دفع إلكتروني/ })).toHaveAttribute("aria-checked", "false");
  expect(screen.getByLabelText(/نسبة العربون/)).toHaveValue("30");
  fireEvent.click(screen.getByRole("switch", { name: /دفع عربون/ }));
  expect(screen.queryByLabelText(/نسبة العربون/)).toBeNull();
});

test("the payout form shows the review state", () => {
  const { rerender } = render(<PayoutForm action={action} approved={empty} pending={raha} status="pending" note={null} />);
  expect(screen.getByText(/بانتظار مراجعة Jolt/)).toBeInTheDocument();
  rerender(<PayoutForm action={action} approved={raha} pending={raha} status="returned" note="اسم المستفيد لا يطابق السجل" />);
  expect(screen.getByText(/اسم المستفيد لا يطابق السجل/)).toBeInTheDocument();
  rerender(<PayoutForm action={action} approved={raha} pending={null} status="none" note={null} />);
  expect(screen.getByText("SA03 8000 0000 6080 1016 7519")).toBeInTheDocument();
  expect(screen.getByText(/معتمدة/)).toBeInTheDocument();
});

test("the admin queue shows the new details beside the approved ones with both buttons", () => {
  render(<PayoutReview review={adminAction} rows={[{
    supplierId: "11111111-1111-1111-1111-111111111111", tradeName: "مصنع الراحة", legalName: "شركة الراحة",
    pending: { ...raha, iban: "SA4420000001234567891234" }, approved: raha, submittedAt: "2026-12-15T08:00:00Z",
  }]} />);
  const row = screen.getAllByText("مصنع الراحة")[0].closest("li")!;
  expect(within(row).getByText("SA44 2000 0001 2345 6789 1234")).toBeInTheDocument();
  expect(within(row).getByText("SA03 8000 0000 6080 1016 7519")).toBeInTheDocument();
  expect(within(row).getByRole("button", { name: "اعتماد" })).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button", { name: "إعادة للمورد" }));
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: "إعادة" })).toBeDisabled();
});

test("the admin queue is empty without pending details", () => {
  render(<PayoutReview review={adminAction} rows={[]} />);
  expect(screen.getByText(/لا توجد بيانات دفع بانتظار المراجعة/)).toBeInTheDocument();
});

test("payout notifications", () => {
  expect(notificationText("payout_review", { supplier_id: "s1", name: "مصنع الراحة" })).toMatchObject({
    title: "بيانات دفع للمراجعة", href: "/admin/suppliers/payouts",
  });
  expect(notificationText("payout_review", { name: "مصنع الراحة" }).body).toContain("مصنع الراحة");
  expect(notificationText("payout_reviewed", { decision: "approve" })).toMatchObject({ title: "اعتُمدت بيانات الدفع", href: "/supplier/settings#payments" });
  const returned = notificationText("payout_reviewed", { decision: "return", note: "الآيبان لا يطابق" });
  expect(returned.title).toBe("أُعيدت بيانات الدفع");
  expect(returned.body).toContain("الآيبان لا يطابق");
});

test("minors: too many receipts has an Arabic message", () => {
  expect(purchaseErrorMessage("TOO_MANY_FILES")).toBe("أرفقت 5 إيصالات لهذا الطلب، وهو الحد الأقصى");
});
