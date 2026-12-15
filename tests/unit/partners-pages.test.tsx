import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { PartnersLocked } from "@/components/partners/locked";
import { ProductCard } from "@/components/partners/product-card";
import { ProductDetail } from "@/components/partners/product-detail";
import type { CatalogueCard, PartnerProduct } from "@/lib/partners/catalogue";

const card: CatalogueCard = { id: "p1", name: "جلسة خارجية", brand: null, supplierName: "مصنع الراحة", coverUrl: null, priceType: "fixed",
  negotiable: false, subPrice: 420000, basePrice: 500000, strike: true, stock: "in_stock", deliveryFee: 15000, freeDelivery: false,
  badge: true, savingText: "وفّر 800 ر.س (16%)" };

test("without access the section explains itself and links to the subscription, with no products", () => {
  render(<PartnersLocked />);
  expect(screen.getByRole("heading", { name: "أسعار شركاء Jolt" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /اشتراكي|فعّل اشتراكك/ })).toHaveAttribute("href", "/owner/subscription");
});

test("a card shows the price, the badge and the delivery fee", () => {
  render(<ProductCard card={card} city={7} />);
  expect(screen.getByRole("link", { name: /جلسة خارجية/ })).toHaveAttribute("href", "/owner/partners/p1?city=7");
  expect(screen.getByText("سعر شريك Jolt")).toBeInTheDocument();
  expect(screen.getByText("وفّر 800 ر.س (16%)")).toBeInTheDocument();
  expect(screen.getByText(/التوصيل 150 ر.س/)).toBeInTheDocument();
});

test("price types and free delivery read correctly on a card", () => {
  const { rerender } = render(<ProductCard card={{ ...card, priceType: "from", strike: false, badge: false, savingText: null }} city={7} />);
  expect(screen.getByText(/يبدأ من/)).toBeInTheDocument();
  expect(screen.queryByText("سعر شريك Jolt")).toBeNull();
  rerender(<ProductCard card={{ ...card, negotiable: true, freeDelivery: true }} city={7} />);
  expect(screen.getByText("قابل للتفاوض")).toBeInTheDocument();
  expect(screen.getByText("توصيل مجاني")).toBeInTheDocument();
  rerender(<ProductCard card={{ ...card, subPrice: null, basePrice: null, strike: false, priceType: "negotiable", negotiable: true }} city={7} />);
  expect(screen.getByText("السعر عند الاستفسار")).toBeInTheDocument();
});

const product: PartnerProduct = {
  id: "p1", name: "جلسة خارجية", brand: "الراحة", category: "الأثاث والجلسات", description: "جلسة خارجية مقاومة للشمس.", specs: [{ label: "الخامة", value: "ألمنيوم" }],
  videoUrl: null, basePrice: 500000, partnerPrice: 420000, priceType: "fixed", negotiable: false, minQty: 1, warranty: "سنتان",
  saleTerms: "يُسلّم بعد التأكيد", returnPolicy: "7 أيام", validUntil: null, images: [], variants: [], stock: { status: "in_stock", quantity: null },
  offers: ["خصم 10%"], city: { id: 7, name: "الرياض", deliveryAvailable: true, deliveryFee: 15000, installationAvailable: false, installationFee: 0, leadMin: 2, leadMax: 5 },
  freeDelivery: false, freeInstallation: false, vatNote: "الأسعار شاملة ضريبة القيمة المضافة",
  supplier: { tradeName: "مصنع الراحة", logoUrl: null, mainCity: "الرياض", about: "مصنع أثاث" },
  benefit: { badge: true, saving_amount: 80000, saving_pct: 16, up_to: false, labels: [], quantity: null, blocked: false, expired: false },
  buyable: false, methods: [], canNegotiate: false, negotiationId: null, raw: {},
};

test("the product page offers only «استفسر عن المنتج» and never presents the price as final", () => {
  render(<ProductDetail product={product} city={7} />);
  expect(screen.getByRole("link", { name: "استفسر عن المنتج" })).toHaveAttribute("href", "/owner/partners/p1/ask?city=7");
  expect(screen.queryByRole("button", { name: /اشترِ|تفاوض/ })).toBeNull();
  expect(screen.queryByRole("link", { name: /اشترِ|تفاوض/ })).toBeNull();
  expect(screen.getByText(/لا يشمل التوصيل والتركيب/)).toBeInTheDocument();
  expect(screen.getByText("خصم 10%")).toBeInTheDocument();
  expect(screen.getByText("ألمنيوم")).toBeInTheDocument();
  expect(screen.getByText(/2–5 أيام/)).toBeInTheDocument();
  expect(screen.getByText("مصنع الراحة")).toBeInTheDocument();
});
