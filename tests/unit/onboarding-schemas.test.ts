import { describe, expect, test } from "vitest";
import { parseBank, parseDetails, parseFacilities, parsePlan, parsePolicies, parsePricing } from "@/lib/onboarding/schemas";

const details = { name: "شاليه الورد", type: "chalet", city: "1", address: "حي النرجس", description: "شاليه عائلي", location: "", slug: "rose-chalet" };
const pricing = { booking_unit: "night", base_price: "850", weekend_price: "", check_in: "16:00", check_out: "12:00", working_days: ["0", "1", "2", "3", "4", "5", "6"], min_nights: "1" };
const POLICY = "6f1c2f9e-2d4b-4a3a-9c1e-0b2a3c4d5e6f";

describe("details", () => {
  test("valid", () => {
    const r = parseDetails(details);
    expect(r).toEqual({ ok: true, data: { name: "شاليه الورد", type: "chalet", cityId: 1, address: "حي النرجس", description: "شاليه عائلي", lat: null, lng: null, slug: "rose-chalet", districtId: null } });
  });
  test("short name", () => {
    expect(parseDetails({ ...details, name: "ش" })).toEqual({ ok: false, errors: { name: "اسم الشاليه قصير جداً" } });
  });
  test("no city", () => {
    expect(parseDetails({ ...details, city: "" })).toEqual({ ok: false, errors: { city: "اختر المدينة" } });
  });
  test("maps link becomes coordinates; junk location rejected", () => {
    const r = parseDetails({ ...details, location: "https://maps.google.com/?q=26.42,50.08" });
    expect(r.ok && [r.data.lat, r.data.lng]).toEqual([26.42, 50.08]);
    expect(parseDetails({ ...details, location: "عند الدوار" })).toEqual({ ok: false, errors: { location: "لم نتعرف على الموقع، الصق رابط خرائط Google أو الإحداثيات" } });
  });
  test("bad slug", () => {
    expect(parseDetails({ ...details, slug: "Chalet One" })).toEqual({ ok: false, errors: { slug: "استخدم حروفاً إنجليزية صغيرة وأرقاماً وشرطات فقط" } });
  });
});

describe("facilities", () => {
  test("Arabic digits", () => {
    const r = parseFacilities({ max_guests: "٢٠", rooms_count: "٣", facilities_count: "", amenities: ["1", "4"] });
    expect(r).toEqual({ ok: true, data: { maxGuests: 20, roomsCount: 3, facilitiesCount: null, amenityIds: [1, 4] } });
  });
  test("zero capacity", () => {
    expect(parseFacilities({ max_guests: "0" })).toEqual({ ok: false, errors: { max_guests: "السعة يجب أن تكون 1 على الأقل" } });
  });
});

describe("pricing", () => {
  test("Arabic decimal separator in a price", () => {
    const r = parsePricing({ ...pricing, base_price: "٨٥٠٫٥" });
    expect(r.ok && r.data.basePrice).toBe(85050);
  });
  test("Arabic-digit base price → halalas; empty weekend → null", () => {
    const r = parsePricing({ ...pricing, base_price: "٨٥٠" });
    expect(r.ok && r.data.basePrice).toBe(85000);
    expect(r.ok && r.data.weekendPrice).toBeNull();
    expect(r.ok && r.data.workingDays).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  test("non-number price", () => {
    expect(parsePricing({ ...pricing, base_price: "abc" })).toEqual({ ok: false, errors: { base_price: "أدخل السعر بالريال، مثل 850" } });
  });
  test("no working days", () => {
    expect(parsePricing({ ...pricing, working_days: [] })).toEqual({ ok: false, errors: { working_days: "اختر يوماً واحداً على الأقل" } });
  });
  test("period unit needs periods", () => {
    expect(parsePricing({ ...pricing, booking_unit: "period", base_price: "" })).toEqual({ ok: false, errors: { periods: "أضف فترة واحدة على الأقل" } });
  });
  test("periods parsed from parallel arrays", () => {
    const r = parsePricing({
      ...pricing, booking_unit: "period", base_price: "",
      period_name: ["صباحية", "مسائية"], period_start: ["08:00", "16:00"], period_end: ["15:00", "23:59"], period_price: ["400", "٦٠٠"],
    });
    expect(r.ok && r.data.periods).toEqual([
      { name: "صباحية", start: "08:00", end: "15:00", price: 40000 },
      { name: "مسائية", start: "16:00", end: "23:59", price: 60000 },
    ]);
  });
});

describe("policies, plan, bank", () => {
  test("license required", () => {
    expect(parsePolicies({ booking_mode: "request", cancellation_policy_id: POLICY, license_number: " " }))
      .toEqual({ ok: false, errors: { license_number: "أدخل رقم ترخيص وزارة السياحة" } });
  });
  test("plan required", () => {
    expect(parsePlan({})).toEqual({ ok: false, errors: { plan_id: "اختر الخطة" } });
  });
  test("IBAN normalised", () => {
    const r = parseBank({ bank_name: "الراجحي", iban: "sa03 8000 0000 6080 1016 7519", beneficiary_name: "سارة", national_id_last4: "١٢٣٤" });
    expect(r).toEqual({ ok: true, data: { bankName: "الراجحي", iban: "SA0380000000608010167519", beneficiaryName: "سارة", nationalIdLast4: "1234" } });
  });
  test("IBAN failing mod-97", () => {
    const r = parseBank({ bank_name: "الراجحي", iban: "SA0380000000608010167518", beneficiary_name: "سارة", national_id_last4: "1234" });
    expect(r).toEqual({ ok: false, errors: { iban: "رقم الآيبان غير صحيح" } });
  });
});
