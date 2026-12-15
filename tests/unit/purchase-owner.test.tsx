import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { PAYMENT_STATE_LABEL, STATUS_LABEL, ownerActions, supplierActions, toOrderView, type OrderView } from "@/lib/purchases/orders";
import { OrderTimeline } from "@/components/purchases/order-timeline";
import { OrderSummary } from "@/components/purchases/order-summary";
import { PaymentPanel } from "@/components/purchases/payment-panel";
import { OrderList } from "@/components/purchases/order-list";
import { notificationText } from "@/lib/notifications/templates";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/purchases/actions", () => ({ prepareReceiptUpload: vi.fn() }));
vi.mock("@/lib/partners/actions", () => ({ prepareInquiryUploads: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createBrowserSupabase: vi.fn() }));

const raw = {
  id: "11111111-1111-1111-1111-111111111111", reference: "JP1000001", role: "owner", status: "awaiting_payment", payment_state: "unpaid",
  payment_method: "bank_transfer", needs_owner_approval: false, product_id: "p1", product_name: "جلسة خارجية", variant_name: null, cover_path: null,
  quantity: 2, with_delivery: true, with_installation: false, address: "حي النرجس، شارع الأمير سلطان", note: null, unit_price: 420000,
  items_total: 840000, discount_total: 0, delivery_fee: 15000, installation_fee: 0, vat_rate: 0, vat_amount: 0, total: 855000,
  deposit_pct: null, deposit_amount: null, due_on_delivery: 0, eta_from: "2026-12-17", eta_to: "2026-12-20", warranty: "سنتان",
  sale_terms: "شروط", return_policy: "سياسة", cancel_reason: null, supplier_name: "مصنع الراحة", supplier_phone: "0500000000",
  owner_name: "علي", city: "الرياض", inquiry_id: "22222222-2222-2222-2222-222222222222", created_at: "2026-12-15T08:00:00Z",
  payout: { iban: "SA0380000000608010167519", beneficiary: "مصنع الراحة", bank_name: "بنك الراجحي", payment_link: null },
  receipts: [], events: [
    { at: "2026-12-15T08:00:00Z", actor: "owner", status: "new", payment_state: "unpaid", note: null },
    { at: "2026-12-15T08:00:01Z", actor: "system", status: "confirmed", payment_state: "unpaid", note: null },
    { at: "2026-12-15T08:00:02Z", actor: "system", status: "awaiting_payment", payment_state: "unpaid", note: null },
  ],
};
const v = (over: Record<string, unknown> = {}): OrderView => toOrderView({ ...raw, ...over }, (p) => `https://x/${p}`, {});
const noop = vi.fn(async () => ({ ok: true }));
const actions = { report: noop, accept: noop, confirm: noop, cancel: noop };

test("every state has an Arabic label, and payment is labelled apart from the status", () => {
  expect(Object.keys(STATUS_LABEL)).toHaveLength(12);
  expect(STATUS_LABEL.awaiting_supplier).toBe("بانتظار تأكيد المورد");
  expect(STATUS_LABEL.out_for_delivery).toBe("في الطريق إليك");
  expect(PAYMENT_STATE_LABEL.unpaid).toBe("غير مدفوع");
  expect(PAYMENT_STATE_LABEL.proof_sent).toMatch(/بانتظار تأكيد المورد/);
});

test("owner actions follow the state", () => {
  expect(ownerActions(v())).toMatchObject({ pay: true, receiptRequired: true, cancel: true, acceptChanges: false, confirmReceipt: false });
  expect(ownerActions(v({ payment_method: "payment_link" })).receiptRequired).toBe(false);
  expect(ownerActions(v({ status: "awaiting_supplier", needs_owner_approval: true }))).toMatchObject({ acceptChanges: true, pay: false, cancel: true });
  expect(ownerActions(v({ status: "delivered", payment_state: "unpaid", payment_method: "cash_on_delivery" }))).toMatchObject({ confirmReceipt: false, cancel: false });
  expect(ownerActions(v({ status: "delivered", payment_state: "paid" })).confirmReceipt).toBe(true);
  expect(ownerActions(v({ status: "paid", payment_state: "paid" })).cancel).toBe(false);
  expect(ownerActions(v({ role: "supplier" })).pay).toBe(false);
});

test("supplier actions follow the state", () => {
  const s = (o: Record<string, unknown>) => supplierActions(v({ role: "supplier", ...o }));
  expect(s({ status: "awaiting_supplier" })).toMatchObject({ confirm: true, confirmPayment: false, cancel: ["cancelled"] });
  expect(s({ status: "awaiting_supplier", needs_owner_approval: true }).confirm).toBe(false);
  expect(s({}).confirmPayment).toBe(true);
  expect(s({ status: "paid", payment_state: "paid" })).toMatchObject({ advance: ["preparing", "shipped", "out_for_delivery", "delivered"], cancel: ["cancelled", "returned"] });
  expect(s({ status: "shipped", payment_state: "unpaid", payment_method: "cash_on_delivery" })).toMatchObject({ confirmPayment: true, advance: ["out_for_delivery", "delivered"], cancel: [] });
  expect(s({ status: "completed", payment_state: "paid" })).toMatchObject({ confirm: false, confirmPayment: false, advance: [], cancel: [] });
});

test("pay instructions show the order's snapshot bank details, the amount and the receipt upload", () => {
  render(<PaymentPanel view={v()} actions={actions} />);
  expect(screen.getByText("SA03 8000 0000 6080 1016 7519")).toBeInTheDocument();
  expect(screen.getByText("بنك الراجحي")).toBeInTheDocument();
  expect(screen.getByText(/8,550/)).toBeInTheDocument();
  expect(screen.getByLabelText(/إيصال التحويل/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إلغاء الطلب" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "تم الاستلام" })).toBeNull();
});

test("a payment link opens the supplier's page and «دفعت» needs no receipt", () => {
  render(<PaymentPanel view={v({ payment_method: "payment_link", payout: { payment_link: "https://pay.example.com/raha" } })} actions={actions} />);
  expect(screen.getByRole("link", { name: /ادفع عبر رابط المورد/ })).toHaveAttribute("href", "https://pay.example.com/raha");
  expect(screen.getByRole("button", { name: "دفعت" })).toBeInTheDocument();
});

test("changes to accept, and «تم الاستلام» only when delivered and paid", () => {
  const { rerender } = render(<PaymentPanel view={v({ status: "awaiting_supplier", needs_owner_approval: true })} actions={actions} />);
  expect(screen.getByRole("button", { name: "الموافقة على التعديل" })).toBeInTheDocument();
  rerender(<PaymentPanel view={v({ status: "delivered", payment_state: "unpaid", payment_method: "cash_on_delivery", due_on_delivery: 855000 })} actions={actions} />);
  expect(screen.queryByRole("button", { name: "تم الاستلام" })).toBeNull();
  expect(screen.getByText(/بانتظار تأكيد المورد استلام المبلغ/)).toBeInTheDocument();
  rerender(<PaymentPanel view={v({ status: "delivered", payment_state: "paid" })} actions={actions} />);
  expect(screen.getByRole("button", { name: "تم الاستلام" })).toBeInTheDocument();
});

test("cancelling asks for a reason", () => {
  render(<PaymentPanel view={v()} actions={actions} />);
  fireEvent.click(screen.getByRole("button", { name: "إلغاء الطلب" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("button", { name: "تأكيد الإلغاء" })).toBeDisabled();
});

test("the timeline and summary", () => {
  render(<><OrderSummary view={v()} /><OrderTimeline events={v().events} /></>);
  const timeline = screen.getByRole("list", { name: "سجل الطلب" });
  expect(within(timeline).getAllByRole("listitem")).toHaveLength(3);
  expect(timeline).toHaveTextContent("بانتظار الدفع");
  expect(screen.getByText("JP1000001")).toBeInTheDocument();
  expect(screen.getByText(/غير مدفوع/)).toBeInTheDocument();
});

test("the list links each order and shows status and payment apart", () => {
  render(<OrderList base="/owner/partners/orders" rows={[{ id: "o1", reference: "JP1000001", productName: "جلسة خارجية", variantName: null,
    quantity: 2, total: 855000, status: "awaiting_payment", paymentState: "unpaid", paymentMethod: "bank_transfer", needsOwnerApproval: false,
    createdAt: "2026-12-15T08:00:00Z", supplierName: "مصنع الراحة", ownerName: "علي", city: "الرياض", coverUrl: null }]} side="owner" />);
  expect(screen.getByRole("link", { name: /جلسة خارجية/ })).toHaveAttribute("href", "/owner/partners/orders/o1");
  expect(screen.getByText("بانتظار الدفع")).toBeInTheDocument();
  expect(screen.getByText("غير مدفوع")).toBeInTheDocument();
});

test("order notifications open the order for each side", () => {
  const n = notificationText("order_new", { order_id: "o1", reference: "JP1000001", name: "جلسة", owner_name: "علي" });
  expect(n).toMatchObject({ title: "طلب شراء جديد", href: "/supplier/orders/o1" });
  expect(n.body).toContain("JP1000001");
  const o = notificationText("order_update", { order_id: "o1", reference: "JP1000001", status: "shipped", to: "owner" });
  expect(o.href).toBe("/owner/partners/orders/o1");
  expect(o.body).toContain("تم الشحن");
  expect(notificationText("order_update", { order_id: "o1", status: "paid", to: "supplier" }).href).toBe("/supplier/orders/o1");
});

test("the order page embeds the conversation under its own heading", async () => {
  const { InquiryThreadView } = await import("@/components/partners/thread");
  render(<InquiryThreadView embedded send={noop} close={noop} thread={{ id: "i1", role: "owner", status: "open", locked: false, productId: "p1",
    productName: "جلسة خارجية", coverUrl: null, supplierName: "مصنع الراحة", ownerName: "علي", city: "الرياض",
    messages: [{ id: "m1", mine: true, sender: "owner", body: "طلب شراء JP1000001 — الكمية 2", files: [], at: "2026-12-15T08:00:00Z" }] }} />);
  expect(screen.getByRole("heading", { level: 2, name: "المحادثة مع مصنع الراحة" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  expect(screen.getByText(/طلب شراء JP1000001/)).toBeInTheDocument();
});

test("minors: a receipt is required for a transfer deposit and for any report after the first", () => {
  expect(ownerActions(v({ payment_method: "deposit", payout: { ...raw.payout, payment_link: null } })).receiptRequired).toBe(true);
  expect(ownerActions(v({ payment_method: "deposit", payout: { ...raw.payout, payment_link: "https://pay.example.com/x" } })).receiptRequired).toBe(false);
  expect(ownerActions(v({ payment_method: "payment_link", payment_state: "proof_sent" })).receiptRequired).toBe(true);
});
