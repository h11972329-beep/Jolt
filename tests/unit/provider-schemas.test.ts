import { describe, expect, test } from "vitest";
import { parseAvailability, parseBusiness, parseCoverage, parsePaymentMethods, parseService } from "@/lib/provider/schemas";

describe("parseBusiness", () => {
  test("accepts a complete business with Arabic digits", () => {
    const r = parseBusiness({ business_name: " مؤسسة المرح ", cr_number: "١٠١٠١٢٣٤٥٦", contact_phone: "٠٥٥١٢٣٤٥٦٧", city: "1", description: "" });
    expect(r).toEqual({ ok: true, data: { businessName: "مؤسسة المرح", crNumber: "1010123456", contactPhone: "0551234567", cityId: 1, description: null } });
  });
  test("explains each bad field", () => {
    const r = parseBusiness({ business_name: "م", cr_number: "123", contact_phone: "123", city: "", description: "x".repeat(501) });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toMatchObject({
      business_name: "اكتب اسم المنشأة (2–80 حرفاً)",
      cr_number: "رقم السجل التجاري 10 أرقام",
      contact_phone: "أدخل رقم جوال سعودي يبدأ بـ 05",
      city: "اختر المدينة",
      description: "الوصف طويل جداً (500 حرف كحد أقصى)",
    });
  });
});

describe("parseCoverage", () => {
  test("keeps only checked cities, in halalas, with Arabic digits", () => {
    const r = parseCoverage({ city_1: "on", fee_1: "٥٠", minutes_1: "٤٠", fee_2: "99", minutes_2: "10" });
    expect(r).toEqual({ ok: true, data: [{ cityId: 1, deliveryFee: 5000, travelMinutes: 40 }] });
  });
  test("an empty fee means free delivery", () => {
    expect(parseCoverage({ city_3: "on", fee_3: "", minutes_3: "30" })).toEqual({ ok: true, data: [{ cityId: 3, deliveryFee: 0, travelMinutes: 30 }] });
  });
  test("refuses no city, out-of-range minutes and fees", () => {
    expect(parseCoverage({})).toEqual({ ok: false, errors: { coverage: "اختر مدينة واحدة على الأقل" } });
    expect(parseCoverage({ city_1: "on", fee_1: "10", minutes_1: "3" })).toEqual({ ok: false, errors: { coverage: "زمن الوصول بالدقائق بين 5 و600" } });
    expect(parseCoverage({ city_1: "on", fee_1: "1001", minutes_1: "30" })).toEqual({ ok: false, errors: { coverage: "رسوم التوصيل بين 0 و1000 ريال" } });
  });
});

test("parsePaymentMethods needs at least one", () => {
  expect(parsePaymentMethods({ cash: "on" })).toEqual({ ok: true, data: { acceptsCash: true, acceptsOnline: false, depositRequired: false } });
  expect(parsePaymentMethods({})).toEqual({ ok: false, errors: { methods: "اختر طريقة دفع واحدة على الأقل" } });
});

describe("parseService", () => {
  test("accepts a service", () => {
    expect(parseService({ name: "آلة فشار", category: "4", description: "", price: "٣٥٠", duration: "240", delivery_terms: "", setup_terms: "تركيب مجاني" }))
      .toEqual({ ok: true, data: { name: "آلة فشار", categoryId: 4, description: null, price: 35000, durationMinutes: 240, deliveryTerms: null, setupTerms: "تركيب مجاني" } });
  });
  test("explains bad fields", () => {
    const r = parseService({ name: "", category: "", price: "abc", duration: "5", delivery_terms: "x".repeat(301) });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toMatchObject({
      name: "اكتب اسم الخدمة (2–80 حرفاً)", category: "اختر القسم", price: "أدخل السعر بالريال، مثل 350",
      duration: "المدة بالدقائق بين 15 و1440", delivery_terms: "النص طويل جداً (300 حرف كحد أقصى)",
    });
  });
});

describe("parseAvailability", () => {
  test("accepts days and hours", () => {
    expect(parseAvailability({ weekdays: ["5", "4"], start: "16:00", end: "23:00" }))
      .toEqual({ ok: true, data: { weekdays: [4, 5], start: "16:00", end: "23:00" } });
  });
  test("needs a day and an end after the start", () => {
    expect(parseAvailability({ start: "08:00", end: "09:00" })).toEqual({ ok: false, errors: { weekdays: "اختر يوماً واحداً على الأقل" } });
    expect(parseAvailability({ weekdays: "1", start: "10:00", end: "09:00" })).toEqual({ ok: false, errors: { end: "وقت النهاية بعد وقت البداية" } });
  });
});
