import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { toNegotiationRow, toNegotiationView, type NegotiationView } from "@/lib/negotiations/negotiations";
import { NegotiationPanel } from "@/components/negotiations/negotiation-panel";
import { QuoteCard } from "@/components/negotiations/quote-card";
import { QuoteCheckoutForm } from "@/components/negotiations/quote-checkout-form";
import { NegotiationList } from "@/components/negotiations/negotiation-list";
import { OfferForm } from "@/components/negotiations/offer-form";
import { ProductDetail } from "@/components/partners/product-detail";
import type { PartnerProduct } from "@/lib/partners/catalogue";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const N = "11111111-1111-1111-1111-111111111111";
const future = new Date(Date.now() + 2 * 86400000).toISOString();
const raw = {
  id: N, reference: "JN1000001", role: "owner", status: "open", turn: "owner", product_id: "p1", product_name: "جلسة خارجية",
  variant_name: null, quantity: 2, with_delivery: true, with_installation: false, min_qty: 1, cover_path: null, inquiry_id: null,
  supplier_name: "مصنع الراحة", owner_name: "علي", city: "الرياض", last_offer_at: "2026-12-15T08:00:00Z", end_reason: null, order_id: null,
  base_delivery_fee: 15000, base_installation_fee: 0, base_lead_min: 2, base_lead_max: 5, quote: null,
  offers: [
    { actor: "owner", quantity: 2, unit_price: 380000, note: null, created_at: "2026-12-15T07:00:00Z" },
    { actor: "supplier", quantity: 2, unit_price: 400000, delivery_fee: 10000, installation_fee: null, lead_days_min: 2, lead_days_max: 4, valid_days: 3, note: "آخر سعر", created_at: "2026-12-15T08:00:00Z" },
  ],
};
const quote = {
  id: "33333333-3333-3333-3333-333333333333", status: "active", valid_until: future, quantity: 2, unit_price: 400000, items_total: 800000,
  discount_total: 200000, delivery_fee: 10000, installation_fee: 0, vat_rate: 0, vat_amount: 0, total: 810000, lead_days_min: 2, lead_days_max: 4,
  warranty: "سنتان", sale_terms: null, return_policy: null, order_id: null,
};
const v = (over: Record<string, unknown> = {}): NegotiationView => toNegotiationView({ ...raw, ...over }, (p) => `https://x/${p}`);
const noop = vi.fn(async () => ({ ok: true }));
const actions = { counter: noop, accept: noop, decline: noop, withdraw: noop };

test("on the owner's turn the panel says so and offers counter, accept, decline and withdraw", () => {
  render(<NegotiationPanel view={v()} actions={actions} />);
  expect(screen.getByText("دورك للرد")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "قبول العرض" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "رفض" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "انسحاب" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "إرسال عرض مقابل" })).toBeInTheDocument();
  expect(screen.getByText("آخر سعر")).toBeInTheDocument();
});

test("while waiting for the supplier only withdraw is offered", () => {
  render(<NegotiationPanel view={v({ turn: "supplier" })} actions={actions} />);
  expect(screen.getByText("بانتظار رد المورد")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "قبول العرض" })).toBeNull();
  expect(screen.queryByRole("button", { name: "إرسال عرض مقابل" })).toBeNull();
  expect(screen.getByRole("button", { name: "انسحاب" })).toBeInTheDocument();
});

test("an agreed negotiation shows the binding quote with its validity and total, and a buy link", () => {
  render(<NegotiationPanel view={v({ status: "agreed", quote })} actions={actions} />);
  expect(screen.getByText(/عرض سعر نهائي ملزم — صالح حتى/)).toBeInTheDocument();
  expect(screen.getAllByText(/8,100/).length).toBeGreaterThan(0);
  expect(screen.getByRole("link", { name: "تأكيد الشراء" })).toHaveAttribute("href", "#buy");
  expect(screen.queryByRole("button", { name: "انسحاب" })).toBeNull();
});

test("an expired quote has no buy link", () => {
  render(<QuoteCard quote={{ ...v({ status: "agreed", quote }).quote!, validUntil: "2020-01-01T00:00:00Z" }} canBuy={false} />);
  expect(screen.queryByRole("link", { name: "تأكيد الشراء" })).toBeNull();
});

test("the quote checkout submits the database's total and deposit", async () => {
  const getTerms = vi.fn(async () => ({ ok: true as const, terms: { total: 810000, depositPct: 30, depositAmount: 243000, dueOnDelivery: 567000,
    methods: ["bank_transfer", "deposit"], etaFrom: "2026-12-17", etaTo: "2026-12-19", validUntil: future } }));
  const action = vi.fn(async () => ({ ok: false }));
  const { container } = render(<QuoteCheckoutForm negotiation={N} quoteId={quote.id} getTerms={getTerms} action={action} supplierName="مصنع الراحة"
    initial={{ total: 810000, depositPct: 30, depositAmount: null, dueOnDelivery: 0, methods: ["bank_transfer", "deposit"], etaFrom: "2026-12-17", etaTo: "2026-12-19", validUntil: future }} />);
  fireEvent.click(screen.getByLabelText("دفع عربون"));
  await waitFor(() => expect(getTerms).toHaveBeenCalledWith(quote.id, "deposit"));
  await waitFor(() => expect((container.querySelector("input[name=expected_deposit]") as HTMLInputElement).value).toBe("243000"));
  expect((container.querySelector("input[name=expected_total]") as HTMLInputElement).value).toBe("810000");
  expect((container.querySelector("input[name=quote]") as HTMLInputElement).value).toBe(quote.id);
});

test("the owner's offer form has no fee or validity fields; the supplier's has them prefilled", () => {
  const { unmount } = render(<OfferForm role="owner" view={v()} action={noop} />);
  expect(screen.getByLabelText(/سعر الوحدة/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/رسوم التوصيل/)).toBeNull();
  unmount();
  render(<OfferForm role="supplier" view={v({ role: "supplier", turn: "supplier", offers: [raw.offers[0]] })} action={noop} />);
  expect(screen.getByLabelText(/رسوم التوصيل/)).toHaveValue("150");
  expect(screen.getByLabelText(/صلاحية العرض/)).toHaveValue("3");
  expect(screen.getByLabelText(/أقل مدة/)).toHaveValue("2");
});

test("the list says whose turn it is", () => {
  const row = toNegotiationRow({ ...raw, unit_price: 400000 }, (p) => p);
  render(<NegotiationList rows={[row, { ...row, id: "x", turn: "supplier" }]} base="/owner/partners/negotiations" />);
  expect(screen.getByText("دورك للرد")).toBeInTheDocument();
  expect(screen.getByText("بانتظار الطرف الآخر")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: /جلسة خارجية/ })[0]).toHaveAttribute("href", `/owner/partners/negotiations/${N}`);
});

const product = {
  id: "p1", name: "جلسة خارجية", brand: null, category: null, description: null, specs: [], videoUrl: null, basePrice: 500000, partnerPrice: 420000,
  priceType: "fixed", negotiable: true, minQty: 1, warranty: null, saleTerms: null, returnPolicy: null, validUntil: null, images: [], variants: [],
  stock: null, offers: [], city: { id: 7, name: "الرياض", deliveryAvailable: true, deliveryFee: 0, installationAvailable: false, installationFee: 0, leadMin: 1, leadMax: 2 },
  freeDelivery: false, freeInstallation: false, vatNote: "", supplier: { tradeName: "مصنع الراحة", logoUrl: null, mainCity: null, about: null },
  benefit: null, buyable: true, methods: ["bank_transfer"], canNegotiate: true, negotiationId: null, raw: {},
} as PartnerProduct;

test("the product page offers negotiation, or continues an open one", () => {
  const { rerender } = render(<ProductDetail product={product} city={7} />);
  expect(screen.getByRole("link", { name: "تفاوض على السعر" })).toHaveAttribute("href", "/owner/partners/p1/negotiate?city=7");
  rerender(<ProductDetail product={{ ...product, negotiationId: N }} city={7} />);
  expect(screen.getByRole("link", { name: "متابعة التفاوض" })).toHaveAttribute("href", `/owner/partners/negotiations/${N}`);
  rerender(<ProductDetail product={{ ...product, canNegotiate: false }} city={7} />);
  expect(screen.queryByRole("link", { name: /تفاوض/ })).toBeNull();
});
