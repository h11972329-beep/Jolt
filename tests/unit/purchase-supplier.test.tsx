import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { toOrderView } from "@/lib/purchases/orders";
import { SupplierOrderActions } from "@/components/purchases/supplier-order-actions";
import { OrderStats } from "@/components/supplier/engagement-stats";
import { SupplierCentreTabs } from "@/components/purchases/supplier-tabs";
import { changeSchema } from "@/lib/purchases/supplier";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const base = {
  id: "11111111-1111-1111-1111-111111111111", reference: "JP1000001", role: "supplier", status: "awaiting_supplier", payment_state: "unpaid",
  payment_method: "cash_on_delivery", needs_owner_approval: false, product_name: "جلسة خارجية", quantity: 2, total: 855000, unit_price: 420000,
  delivery_fee: 15000, installation_fee: 0, with_delivery: true, with_installation: false, payout: {}, receipts: [], events: [],
};
const v = (o: Record<string, unknown> = {}) => toOrderView({ ...base, ...o }, (p) => p, {});
const noop = vi.fn(async () => ({ ok: true }));
const actions = { confirm: noop, payment: noop, advance: noop, cancel: noop };

test("a new order is confirmed as is, or changed first", () => {
  render(<SupplierOrderActions view={v()} actions={actions} />);
  expect(screen.getByRole("button", { name: "تأكيد الطلب" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إلغاء الطلب" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "تعديل السعر أو الرسوم" }));
  expect(screen.getByLabelText(/سعر القطعة/)).toHaveValue("4200");
  expect(screen.getByLabelText(/رسوم التوصيل/)).toHaveValue("150");
  expect(screen.queryByLabelText(/رسوم التركيب/)).toBeNull();
  expect(screen.getByRole("button", { name: "إرسال التعديل للمالك" })).toBeInTheDocument();
});

test("an order from a binding quote can only change its delivery dates", () => {
  render(<SupplierOrderActions view={v({ quote_id: "33333333-3333-3333-3333-333333333333" })} actions={actions} />);
  expect(screen.queryByRole("button", { name: "تعديل السعر أو الرسوم" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "تعديل موعد التسليم" }));
  expect(screen.queryByLabelText(/سعر القطعة/)).toBeNull();
  expect(screen.queryByLabelText(/رسوم التوصيل/)).toBeNull();
  expect(screen.getByLabelText("التسليم من")).toBeInTheDocument();
  expect(screen.getByText(/السعر ثابت بعرض السعر/)).toBeInTheDocument();
});

test("a change waiting for the owner shows no confirm button", () => {
  render(<SupplierOrderActions view={v({ needs_owner_approval: true })} actions={actions} />);
  expect(screen.getByText(/بانتظار موافقة المالك/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "تأكيد الطلب" })).toBeNull();
});

test("payment received, next steps and return follow the state", () => {
  const { rerender } = render(<SupplierOrderActions view={v({ status: "awaiting_payment", payment_method: "bank_transfer", payment_state: "proof_sent" })} actions={actions} />);
  expect(screen.getByRole("button", { name: "تأكيد استلام المبلغ" })).toBeInTheDocument();
  rerender(<SupplierOrderActions view={v({ status: "awaiting_payment", payment_method: "deposit" })} actions={actions} />);
  expect(screen.getByRole("button", { name: "تأكيد استلام العربون" })).toBeInTheDocument();
  rerender(<SupplierOrderActions view={v({ status: "paid", payment_method: "bank_transfer", payment_state: "paid" })} actions={actions} />);
  for (const name of ["قيد التجهيز", "تم الشحن", "خرج للتوصيل", "تم التسليم"]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "تسجيل إرجاع" })).toBeInTheDocument();
  rerender(<SupplierOrderActions view={v({ status: "completed", payment_state: "paid" })} actions={actions} />);
  expect(screen.queryAllByRole("button")).toHaveLength(0);
});

test("the change schema turns riyals into halalas and keeps only what was given", () => {
  expect(changeSchema.parse({ unit_price: "4,100.50", delivery_fee: "250", installation_fee: "", eta_from: "", eta_to: "", note: " " }))
    .toEqual({ unit_price: 410050, delivery_fee: 25000 });
  expect(changeSchema.safeParse({ unit_price: "-1" }).success).toBe(false);
  expect(changeSchema.safeParse({ eta_from: "2026-12-20", eta_to: "" }).success).toBe(false);
});

test("home counters link to the orders tab", () => {
  render(<OrderStats counts={{ new: 3, inProgress: 2, completed: 7, totalValue: 1858400 }} />);
  expect(screen.getByRole("link", { name: /طلبات جديدة: 3/ })).toHaveAttribute("href", "/supplier/orders");
  expect(screen.getByText("قيد التنفيذ")).toBeInTheDocument();
  expect(screen.getByText("7")).toBeInTheDocument();
  expect(screen.getByText(/18,584/)).toBeInTheDocument();
});

test("the customers centre has inquiries and purchase orders tabs", () => {
  render(<SupplierCentreTabs current="orders" />);
  expect(screen.getByRole("link", { name: "الاستفسارات" })).toHaveAttribute("href", "/supplier/inbox");
  expect(screen.getByRole("link", { name: "طلبات الشراء" })).toHaveAttribute("aria-current", "page");
});
