import { expect, test } from "vitest";
import { parseOffer, parseProduct, parseVariants } from "@/lib/supplier/product-schemas";

const base = { name: "جلسة خارجية", category: "1", description: "", specs: "", video_url: "", base_price: "", partner_price: "",
  price_type: "fixed", min_order_qty: "1", quantity: "", stock_status: "", offer_valid_until: "", warranty: "", sale_terms: "", return_policy: "",
  area: ["1", "2"], serve: ["1"] };

test("a draft needs only a name; everything else is checked when given", () => {
  const r = parseProduct(base);
  expect(r.ok).toBe(true);
  if (r.ok) expect(r.data).toMatchObject({ name: "جلسة خارجية", categoryId: 1, basePrice: null, partnerPrice: null, specs: [], excludedCityIds: [2] });
});

test("prices are taken in riyals and the subscriber price must be below the base price", () => {
  const ok = parseProduct({ ...base, base_price: "5000", partner_price: "4200.50" });
  expect(ok.ok && [ok.data.basePrice, ok.data.partnerPrice]).toEqual([500000, 420050]);
  const bad = parseProduct({ ...base, base_price: "5000", partner_price: "5000" });
  expect(bad).toEqual({ ok: false, errors: { partner_price: "سعر المشترك يجب أن يكون أقل من السعر الأساسي" } });
});

test("specs are «label: value» lines, at most 30", () => {
  const ok = parseProduct({ ...base, specs: "الخامة: ألمنيوم\nالمقاس: 200×90 سم\n" });
  expect(ok.ok && ok.data.specs).toEqual([{ label: "الخامة", value: "ألمنيوم" }, { label: "المقاس", value: "200×90 سم" }]);
  expect(parseProduct({ ...base, specs: "بدون فاصل" })).toEqual({ ok: false, errors: { specs: "اكتب كل مواصفة بالشكل «الاسم: القيمة»" } });
  expect(parseProduct({ ...base, specs: Array.from({ length: 31 }, (_, i) => `م${i}: ق`).join("\n") }))
    .toEqual({ ok: false, errors: { specs: "المواصفات 30 سطراً كحد أقصى" } });
});

test.each([
  ["name", "جل", "اكتب اسم المنتج (3–120 حرفاً)"],
  ["description", "قصير", "الوصف من 20 إلى 4000 حرف"],
  ["video_url", "http://example.com/v", "رابط الفيديو من YouTube أو Vimeo ويبدأ بـ https"],
  ["min_order_qty", "0", "أقل كمية للطلب 1 أو أكثر"],
  ["quantity", "-1", "الكمية رقم صحيح 0 أو أكثر"],
  ["offer_valid_until", "2026-13-40", "اختر تاريخاً صحيحاً"],
  ["warranty", "x", "اكتب الضمان، أو «بدون ضمان»"],
])("product field %s rejects %j", (field, value, message) => {
  const r = parseProduct({ ...base, [field]: value });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.errors[field as keyof typeof r.errors]).toBe(message);
});

test("a YouTube link is accepted", () => {
  expect(parseProduct({ ...base, video_url: "https://www.youtube.com/watch?v=abc" }).ok).toBe(true);
});

test("variants parse with their own prices and stock and keep the same price rule", () => {
  const rows = JSON.stringify([{ id: "", name: "رمادي", sku: "G-1", base_price: "", partner_price: "4000", quantity: "3", stock_status: "low" }]);
  expect(parseVariants({ rows }, 500000)).toEqual({ ok: true, data: [
    { id: null, name: "رمادي", sku: "G-1", basePrice: null, partnerPrice: 400000, quantity: 3, stockStatus: "low" },
  ] });
  const bad = JSON.stringify([{ name: "بيج", base_price: "", partner_price: "6000", quantity: "", stock_status: "in_stock" }]);
  expect(parseVariants({ rows: bad }, 500000)).toEqual({ ok: false, errors: { rows: "«بيج»: سعر المشترك يجب أن يكون أقل من السعر الأساسي" } });
  expect(parseVariants({ rows: JSON.stringify([{ name: "", stock_status: "in_stock" }]) }, null)).toEqual({ ok: false, errors: { rows: "اكتب اسماً لكل خيار" } });
  expect(parseVariants({ rows: JSON.stringify(Array.from({ length: 31 }, (_, i) => ({ name: `خ${i}`, stock_status: "in_stock" }))) }, null))
    .toEqual({ ok: false, errors: { rows: "الحد الأقصى 30 خياراً" } });
});

const day = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

test("offers follow their kind's rules", () => {
  expect(parseOffer({ kind: "percent", value: "10", starts_at: "", ends_at: day(5) })).toMatchObject({ ok: true, data: { kind: "percent", value: 10 } });
  expect(parseOffer({ kind: "amount", value: "150", starts_at: "", ends_at: day(5) })).toMatchObject({ ok: true, data: { value: 15000 } });
  expect(parseOffer({ kind: "percent", value: "95", ends_at: day(5) })).toEqual({ ok: false, errors: { value: "النسبة من 1 إلى 90" } });
  expect(parseOffer({ kind: "special_price", value: "100", ends_at: "" })).toEqual({ ok: false, errors: { ends_at: "حدد تاريخ انتهاء العرض" } });
  expect(parseOffer({ kind: "quantity", value: "5", value_kind: "percent", min_qty: "1" })).toEqual({ ok: false, errors: { min_qty: "الكمية 2 أو أكثر" } });
  expect(parseOffer({ kind: "free_delivery" })).toMatchObject({ ok: true, data: { kind: "free_delivery", value: null } });
  expect(parseOffer({ kind: "percent", value: "10", starts_at: day(9), ends_at: day(5) })).toEqual({ ok: false, errors: { ends_at: "ينتهي العرض بعد بدايته" } });
});
