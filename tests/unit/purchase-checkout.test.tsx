import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { CheckoutForm } from "@/components/purchases/checkout-form";
import { ProductDetail } from "@/components/partners/product-detail";
import { REASON_LABEL, toQuote, type Quote } from "@/lib/purchases/checkout";
import type { PartnerProduct } from "@/lib/partners/catalogue";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const raw = {
  unit_price: 399000, items_total: 1596000, discount_total: 84000, delivery_fee: 15000, installation_fee: 5000, vat_rate: 15,
  vat_amount: 242400, total: 1858400, deposit_pct: 30, deposit_amount: 557520, due_on_delivery: 1300880,
  eta_from: "2026-12-17", eta_to: "2026-12-20", needs_confirmation: false, reasons: [],
  methods: ["bank_transfer", "cash_on_delivery", "deposit"], min_qty: 1, delivery_available: true, installation_available: true,
};
const quote: Quote = toQuote(raw);
const product = {
  id: "p1", name: "جلسة خارجية", minQty: 1, warranty: "سنتان", saleTerms: "يُسلّم بعد التأكيد", returnPolicy: "7 أيام",
  variants: [], city: { id: 7, name: "الرياض", deliveryAvailable: true, deliveryFee: 15000, installationAvailable: true, installationFee: 5000, leadMin: 2, leadMax: 5 },
  supplierName: "مصنع الراحة",
};
const initial = { variant: null, quantity: 4, delivery: true, installation: true, method: "deposit" as const };

test("toQuote maps the database quote", () => {
  expect(quote).toMatchObject({ total: 1858400, depositAmount: 557520, dueOnDelivery: 1300880, vatRate: 15, etaFrom: "2026-12-17", reasons: [] });
  expect(toQuote({ ...raw, deposit_amount: null }).depositAmount).toBeNull();
  expect(REASON_LABEL.stock).toMatch(/التوفر/);
});

test("the summary shows every line, the dates, warranty and terms, and only the offered methods", () => {
  render(<CheckoutForm product={product} initial={initial} quote={quote} getQuote={vi.fn()} action={vi.fn(async () => ({ ok: false }))} />);
  const summary = screen.getByRole("region", { name: "ملخص الطلب" });
  for (const [label, amount] of [["المنتجات", "15,960"], ["الخصم", "840"], ["التوصيل", "150"], ["التركيب", "50"],
    ["ضريبة القيمة المضافة 15%", "2,424"], ["الإجمالي", "18,584"], ["العربون (30%)", "5,575.20"], ["المتبقي عند الاستلام", "13,008.80"]] as const) {
    expect(summary).toHaveTextContent(new RegExp(`${label.replace(/[()%]/g, ".")}.*${amount.replace(".", "\\.")}`));
  }
  expect(screen.getByText(/2026-12-17/)).toBeInTheDocument();
  expect(screen.getByText(/سنتان/)).toBeInTheDocument();
  expect(screen.getByText(/يُسلّم بعد التأكيد/)).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "تحويل بنكي" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "دفع عربون" })).toBeChecked();
  expect(screen.queryByRole("radio", { name: "دفع إلكتروني" })).toBeNull();
  expect(screen.queryByText("يحتاج تأكيد المورد")).toBeNull();
  expect(document.querySelector<HTMLInputElement>('input[name="expected_total"]')!.value).toBe("1858400");
});

test("orders that need the supplier say so with the reasons", () => {
  render(<CheckoutForm product={product} initial={{ ...initial, method: "cash_on_delivery" }}
    quote={{ ...quote, depositAmount: null, dueOnDelivery: quote.total, needsConfirmation: true, reasons: ["stock", "cash_on_delivery"] }}
    getQuote={vi.fn()} action={vi.fn(async () => ({ ok: false }))} />);
  expect(screen.getByText("يحتاج تأكيد المورد")).toBeInTheDocument();
  expect(screen.getByText(REASON_LABEL.stock)).toBeInTheDocument();
  expect(screen.getByText(REASON_LABEL.cash_on_delivery)).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "ملخص الطلب" })).toHaveTextContent(/يُدفع عند الاستلام.*18,584/);
});

test("changing the quantity asks the database for a new quote and submits its total", async () => {
  const fresh = { ...quote, total: 999900 };
  const getQuote = vi.fn(async () => ({ ok: true as const, quote: fresh }));
  render(<CheckoutForm product={product} initial={initial} quote={quote} getQuote={getQuote} action={vi.fn(async () => ({ ok: false }))} />);
  await act(async () => { fireEvent.change(screen.getByLabelText(/^الكمية/), { target: { value: "5" } }); });
  await waitFor(() => expect(getQuote).toHaveBeenCalledWith({ product: "p1", city: 7, variant: null, quantity: 5, delivery: true, installation: true, method: "deposit" }));
  await waitFor(() => expect(document.querySelector<HTMLInputElement>('input[name="expected_total"]')!.value).toBe("999900"));
});

test("a quote error is shown and blocks ordering", async () => {
  const getQuote = vi.fn(async () => ({ ok: false as const, message: "الكمية غير صالحة لهذا المنتج" }));
  render(<CheckoutForm product={product} initial={initial} quote={quote} getQuote={getQuote} action={vi.fn(async () => ({ ok: false }))} />);
  await act(async () => { fireEvent.change(screen.getByLabelText(/^الكمية/), { target: { value: "0" } }); });
  expect(await screen.findByText("الكمية غير صالحة لهذا المنتج")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /تأكيد الطلب/ })).toBeDisabled();
});

const full = {
  id: "p1", name: "جلسة خارجية", brand: null, category: null, description: null, specs: [], videoUrl: null, basePrice: 500000, partnerPrice: 420000,
  priceType: "fixed", negotiable: false, minQty: 1, warranty: "سنتان", saleTerms: "شروط", returnPolicy: "سياسة", validUntil: null, images: [],
  variants: [], stock: null, offers: [], city: product.city, freeDelivery: false, freeInstallation: false, vatNote: "",
  supplier: { tradeName: "مصنع الراحة", logoUrl: null, mainCity: null, about: null }, benefit: null, buyable: true, methods: ["bank_transfer"], canNegotiate: false, negotiationId: null, raw: {},
} as PartnerProduct;

test("the product page shows «اشترِ المنتج» only when the product can be bought", () => {
  const { rerender } = render(<ProductDetail product={full} city={7} />);
  expect(screen.getByRole("link", { name: "اشترِ المنتج" })).toHaveAttribute("href", "/owner/partners/p1/buy?city=7");
  expect(screen.getByRole("link", { name: "استفسر عن المنتج" })).toBeInTheDocument();
  rerender(<ProductDetail product={{ ...full, buyable: false }} city={7} />);
  expect(screen.queryByRole("link", { name: "اشترِ المنتج" })).toBeNull();
});

test("minors: the form submits the deposit the owner saw", async () => {
  const fresh = { ...quote, total: 999900, depositAmount: 299970 };
  const getQuote = vi.fn(async () => ({ ok: true as const, quote: fresh }));
  render(<CheckoutForm product={product} initial={initial} quote={quote} getQuote={getQuote} action={vi.fn(async () => ({ ok: false }))} />);
  await act(async () => { fireEvent.change(screen.getByLabelText(/^الكمية/), { target: { value: "5" } }); });
  await waitFor(() => expect(document.querySelector<HTMLInputElement>('input[name="expected_deposit"]')!.value).toBe("299970"));
});
