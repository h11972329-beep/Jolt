import { expect, test } from "vitest";
import { parseServiceAreas, parseSupplierProfile, parseSupplierTerms } from "@/lib/supplier/schemas";

const profile = {
  trade_name: "مصنع الراحة", legal_name: "شركة الراحة للأثاث", cr_number: "١٠١٠١٢٣٤٥٦", vat_number: "", contact_phone: "0555000111",
  email: "Sales@Raha.sa", city: "1", about: "مصنع أثاث خارجي وجلسات للشاليهات منذ 2010.",
};

test("a valid profile parses, with Arabic digits and an optional VAT number", () => {
  const r = parseSupplierProfile(profile);
  expect(r).toEqual({ ok: true, data: {
    tradeName: "مصنع الراحة", legalName: "شركة الراحة للأثاث", crNumber: "1010123456", vatNumber: null, contactPhone: "0555000111",
    email: "sales@raha.sa", mainCityId: 1, about: "مصنع أثاث خارجي وجلسات للشاليهات منذ 2010.",
  } });
});

test.each([
  ["cr_number", "12345", "رقم السجل التجاري 10 أرقام"],
  ["vat_number", "123456789012345", "الرقم الضريبي 15 رقماً يبدأ وينتهي بالرقم 3"],
  ["contact_phone", "123", "أدخل رقم جوال سعودي يبدأ بـ 05"],
  ["email", "not-mail", "أدخل بريداً إلكترونياً صحيحاً"],
  ["about", "قصير", "اكتب نبذة من 20 إلى 1000 حرف"],
  ["trade_name", "x", "اكتب الاسم التجاري (2–80 حرفاً)"],
  ["legal_name", "", "اكتب الاسم النظامي كما في السجل (2–120 حرفاً)"],
  ["city", "", "اختر المدينة الرئيسية"],
])("profile field %s rejects %j", (field, value, message) => {
  const r = parseSupplierProfile({ ...profile, [field]: value });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.errors[field as keyof typeof r.errors]).toBe(message);
});

const cityRow = (id: number, extra: Record<string, string> = {}) => ({
  [`city_${id}`]: "on", [`delivery_${id}`]: "on", [`dfee_${id}`]: "150", [`install_${id}`]: "", [`ifee_${id}`]: "",
  [`dmin_${id}`]: "2", [`dmax_${id}`]: "5", ...extra,
});

test("service areas parse per ticked city, in riyals", () => {
  const r = parseServiceAreas({ ...cityRow(3), ...cityRow(1, { [`install_1`]: "on", [`ifee_1`]: "50" }), city_9: "" });
  expect(r).toEqual({ ok: true, data: [
    { cityId: 1, deliveryAvailable: true, deliveryFee: 15000, installationAvailable: true, installationFee: 5000, leadDaysMin: 2, leadDaysMax: 5 },
    { cityId: 3, deliveryAvailable: true, deliveryFee: 15000, installationAvailable: false, installationFee: 0, leadDaysMin: 2, leadDaysMax: 5 },
  ] });
});

test.each([
  [{}, "اختر مدينة واحدة على الأقل"],
  [cityRow(1, { dmin_1: "6", dmax_1: "2" }), "مدة التوصيل «إلى» يجب ألا تقل عن «من»"],
  [cityRow(1, { dfee_1: "-5" }), "الرسوم بالريال بين 0 و100000"],
  [cityRow(1, { dmax_1: "200" }), "مدة التوصيل بالأيام بين 0 و180"],
])("service areas reject %j", (raw, message) => {
  expect(parseServiceAreas(raw)).toEqual({ ok: false, errors: { areas: message } });
});

test("terms need a warranty, sale terms and a return policy of a real length", () => {
  expect(parseSupplierTerms({ warranty: "بدون ضمان", sale_terms: "يُسلّم بعد تأكيد الطلب.", return_policy: "لا يسترجع بعد الاستخدام." }).ok).toBe(true);
  const r = parseSupplierTerms({ warranty: "", sale_terms: "قصير", return_policy: "" });
  expect(r).toEqual({ ok: false, errors: {
    warranty: "اكتب الضمان، أو «بدون ضمان»", sale_terms: "اكتب شروط البيع (10–3000 حرف)", return_policy: "اكتب سياسة الاسترجاع والاستبدال (10–3000 حرف)",
  } });
});
