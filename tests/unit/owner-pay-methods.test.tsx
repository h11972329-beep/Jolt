import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

import { availableMethods, depositOf, paySettingsSchema } from "@/lib/payments/deposit";
import { PaySettingsForm } from "@/components/owner/pay-settings-form";
import { DepositCard } from "@/components/payments/deposit-card";

const base = { cash: true, deposit: false, transfer: false, depositPercent: 30, platform: false, configured: true };

test("guests see only the chalet's methods; platform only while online payments are on", () => {
  expect(availableMethods(base, true)).toEqual(["cash"]);
  expect(availableMethods({ ...base, deposit: true, platform: true }, true)).toEqual(["platform", "deposit", "cash"]);
  expect(availableMethods({ ...base, cash: false, transfer: true, deposit: true }, false)).toEqual(["transfer", "deposit"]);
  expect(availableMethods({ ...base, deposit: true, platform: true }, false)).toEqual(["deposit", "cash"]);
  expect(availableMethods({ ...base, cash: false, platform: true }, false)).toEqual(["cash"]);
  expect(depositOf(150000, 30)).toBe(45000);
});

test("owner settings: a deposit needs a Saudi IBAN, beneficiary and bank; at least one method", () => {
  const msg = (v: Record<string, unknown>) => { const r = paySettingsSchema.safeParse(v); return r.success ? null : r.error.issues[0]?.message; };
  expect(paySettingsSchema.parse({ cash: "on", deposit: "on", percent: "٥٠", iban: "sa03 8000 0000 6080 1016 7519", beneficiary: " علي ", bank: "بنك D360" }))
    .toEqual({ cash: true, deposit: true, transfer: false, platform: false, percent: 50, iban: "SA0380000000608010167519", beneficiary: "علي", bank: "بنك D360" });
  expect(msg({})).toBe("اختر طريقة دفع واحدة على الأقل");
  expect(msg({ deposit: "on", iban: "SA12", beneficiary: "علي", bank: "بنك" })).toBe("أدخل آيبان سعودياً صحيحاً يبدأ بـ SA ويتكوّن من 24 خانة");
  expect(msg({ cash: "on", percent: "5" })).toBe("نسبة العربون بين 10 و100");
  expect(msg({ transfer: "on", iban: "", beneficiary: "علي", bank: "بنك" })).toBe("أدخل آيبان سعودياً صحيحاً يبدأ بـ SA ويتكوّن من 24 خانة");
});

test("the owner turns on a deposit and enters the account; platform waits for the licence", async () => {
  const save = vi.fn(async () => ({ ok: true, message: "تم" }));
  render(<PaySettingsForm action={save} initial={{ cash: true, deposit: false, transfer: false, percent: 30, iban: "", beneficiary: "", bank: "", platform: false, licensed: false, onlineOn: false }} />);
  expect(screen.getByRole("checkbox", { name: /الدفع عبر المنصة/ })).toBeDisabled();
  expect(screen.getByText(/بعد اعتماد الترخيص/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /عربون بالتحويل/ }));
  fireEvent.change(screen.getByLabelText("الآيبان"), { target: { value: "SA0380000000608010167519" } });
  fireEvent.change(screen.getByLabelText("اسم المستفيد"), { target: { value: "علي" } });
  fireEvent.change(screen.getByLabelText("اسم البنك"), { target: { value: "بنك D360" } });
  fireEvent.click(screen.getByRole("button", { name: "حفظ طرق الدفع" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  const fd = (save.mock.calls[0] as unknown as [unknown, FormData])[1];
  expect(Object.fromEntries(fd)).toMatchObject({ cash: "on", deposit: "on", percent: "30", iban: "SA0380000000608010167519", beneficiary: "علي", bank: "بنك D360" });
});

const dep = { method: "deposit" as const, amount: 45000, total: 150000, status: "pending_approval",
  account: { iban: "SA0380000000608010167519", beneficiary: "علي", bank: "بنك D360" }, receipt: false, receiptAt: null,
  receiptDue: "2027-01-01T12:00:00Z", verified: false };

test("the guest sees the owner's account, the deposit, the rest on arrival and a receipt upload", () => {
  render(<DepositCard d={dep} upload={vi.fn(async () => ({ ok: true }))} />);
  expect(screen.getByText("SA0380000000608010167519")).toBeInTheDocument();
  expect(screen.getByText(/450/)).toBeInTheDocument();
  expect(screen.getByText(/1,050|1050/)).toBeInTheDocument();
  expect(screen.getByText(/وإلا يُلغى الطلب/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفع الإيصال" })).toBeInTheDocument();
});

test("after confirmation the account is hidden and no upload is offered; cash bookings show no card", () => {
  const { rerender, container } = render(<DepositCard d={{ ...dep, status: "confirmed", account: null, receipt: true, verified: true }} />);
  expect(screen.getByText(/تحقق المالك من وصول المبلغ/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /رفع/ })).toBeNull();
  rerender(<DepositCard d={{ ...dep, method: "cash", amount: null }} />);
  expect(container).toBeEmptyDOMElement();
});

test("after the receipt the booking is confirmed; until the owner checks the money the guest may replace the receipt", () => {
  render(<DepositCard d={{ ...dep, status: "confirmed", receipt: true }} upload={vi.fn(async () => ({ ok: true }))} />);
  expect(screen.getByText(/حجزك مؤكد/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفع الإيصال الجديد" })).toBeInTheDocument();
});

test("full transfer: the whole amount to the owner, nothing left for arrival", () => {
  render(<DepositCard d={{ ...dep, method: "transfer", amount: 150000 }} upload={vi.fn(async () => ({ ok: true }))} />);
  expect(screen.getByRole("heading", { name: /تحويل مبلغ الحجز/ })).toBeInTheDocument();
  expect(screen.queryByText("الباقي عند الوصول")).toBeNull();
  expect(screen.getByText(/يتأكد حجزك فور رفع الإيصال/)).toBeInTheDocument();
});

test("the owner offers a full transfer: the account fields appear", () => {
  render(<PaySettingsForm action={vi.fn(async () => ({ ok: true }))} initial={{ cash: true, deposit: false, transfer: false, percent: 30, iban: "", beneficiary: "", bank: "", platform: false, licensed: false, onlineOn: false }} />);
  expect(screen.queryByLabelText("الآيبان")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: /تحويل المبلغ كاملاً/ }));
  expect(screen.getByLabelText("الآيبان")).toBeInTheDocument();
  expect(screen.queryByLabelText(/نسبة العربون/)).toBeNull();
});

import { PaySetupCard } from "@/components/owner/pay-setup-card";

test("the owner home reminds the owner to choose payment methods until a chalet has them", () => {
  const { container, rerender } = render(<PaySetupCard property={null} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<PaySetupCard property={{ id: "p1", name: "شاليه الورد" }} />);
  expect(screen.getByRole("link", { name: /اضبط طرق الدفع لـشاليه الورد/ })).toHaveAttribute("href", "/owner/payments?p=p1");
});
