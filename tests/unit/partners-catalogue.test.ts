import { expect, test } from "vitest";
import { savingText, toCard, toPartnerProduct } from "@/lib/partners/catalogue";
import { partnerErrorMessage } from "@/lib/partners/errors";

const url = (p: string) => `https://cdn.test/${p}`;
const benefit = (x: Record<string, unknown> = {}) => ({ badge: true, saving_amount: 80000, saving_pct: 16, up_to: false, labels: [],
  quantity: null, blocked: false, expired: false, ...x });
const row = (x: Record<string, unknown> = {}) => ({
  id: "p1", name: "جلسة خارجية", brand: "الراحة", category_id: 1, supplier_id: "s1", supplier_name: "مصنع الراحة", cover_path: "s1/p1/a.webp",
  price_type: "fixed", show_negotiable: false, sub_price: 420000, base_price: 500000, stock_status: "in_stock", delivery_fee: 15000,
  free_delivery: false, benefit: benefit(), published_at: "2026-12-14T08:00:00Z", ...x });

test("a card strikes the base price only with a real positive saving", () => {
  const c = toCard(row(), url);
  expect(c).toMatchObject({ id: "p1", supplierName: "مصنع الراحة", subPrice: 420000, basePrice: 500000, strike: true, badge: true,
    coverUrl: "https://cdn.test/s1/p1/a.webp", deliveryFee: 15000 });
  expect(toCard(row({ benefit: benefit({ badge: false, saving_amount: null, saving_pct: null }) }), url)).toMatchObject({ strike: false, badge: false, savingText: null });
  expect(toCard(row({ base_price: null }), url).strike).toBe(false);
  expect(toCard(row({ cover_path: null }), url).coverUrl).toBeNull();
});

test("saving text says «وفّر» or «وفّر حتى» and stays empty without an amount", () => {
  expect(savingText(benefit())).toBe("وفّر 800 ر.س (16%)");
  expect(savingText(benefit({ up_to: true }))).toBe("وفّر حتى 800 ر.س (16%)");
  expect(savingText(benefit({ saving_amount: null, labels: ["توصيل مجاني"] }))).toBe("توصيل مجاني");
  expect(savingText(benefit({ blocked: true }))).toBeNull();
  expect(savingText(null)).toBeNull();
});

test("a product maps the chosen city's fees and its live offers in words", () => {
  const p = toPartnerProduct({
    product: { id: "p1", name: "جلسة", brand: null, category: "الأثاث والجلسات", description: "وصف طويل", specs: [{ label: "الخامة", value: "ألمنيوم" }],
      video_url: null, base_price: 500000, partner_price: 420000, price_type: "fixed", show_negotiable: false, prices_include_vat: true,
      min_order_qty: 2, warranty: "سنتان", sale_terms: "شروط", return_policy: "سياسة", offer_valid_until: null, installation_available: true },
    images: ["s1/p1/a.webp"], variants: [], stock: { status: "low", quantity: 3 },
    offers: [{ kind: "percent", value: 10, value_kind: null, min_qty: null, ends_at: "2026-12-30T00:00:00Z" }],
    cities: [{ city_id: 7, name_ar: "الرياض", delivery_available: true, delivery_fee: 15000, installation_available: true, installation_fee: 5000, lead_days_min: 2, lead_days_max: 5 }],
    supplier: { id: "s1", trade_name: "مصنع الراحة", logo_path: null, about: "نبذة", main_city: "الرياض", vat_registered: false },
    benefit: benefit(),
  }, 7, url);
  expect(p.city).toMatchObject({ name: "الرياض", deliveryFee: 15000, installationFee: 5000, leadMin: 2, leadMax: 5 });
  expect(p.offers).toEqual(["خصم 10%"]);
  expect(p.images).toEqual(["https://cdn.test/s1/p1/a.webp"]);
  expect(p.vatNote).toBe("المورد غير مسجّل في ضريبة القيمة المضافة");
  expect(toPartnerProduct({ ...JSON.parse(JSON.stringify(p.raw)), cities: [] }, 7, url).city).toBeNull();
});

test("partner errors map to Arabic", () => {
  expect(partnerErrorMessage("x NO_ACCESS y")).toBe("هذا القسم متاح للمشتركين في باقة تشمل أسعار شركاء Jolt");
  expect(partnerErrorMessage("INQUIRY_LOCKED")).toBe("لم يعد هذا المنتج متاحاً، لا يمكن إرسال رسائل جديدة");
  expect(partnerErrorMessage("RATE_LIMITED")).toBe("أرسلت رسائل كثيرة، حاول بعد قليل");
  expect(partnerErrorMessage("weird")).toBe("تعذّر تنفيذ الطلب، حاول مرة أخرى");
});
