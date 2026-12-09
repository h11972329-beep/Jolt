import { describe, expect, test } from "vitest";
import { parseCaption, parseDateRule, parseMinNights, parseSeason } from "@/lib/owner/rules";
import { dbErrorMessage } from "@/lib/onboarding/errors";

describe("season", () => {
  test("Arabic digits price, optional min nights", () => {
    expect(parseSeason({ from: "2027-06-01", to: "2027-06-30", price: "١٥٠٠", min_nights: "" }))
      .toEqual({ ok: true, data: { from: "2027-06-01", to: "2027-06-30", price: 150000, minNights: null } });
  });
  test("end before start", () => {
    expect(parseSeason({ from: "2027-06-10", to: "2027-06-01", price: "100" })).toEqual({ ok: false, errors: { to: "تاريخ النهاية قبل البداية" } });
  });
  test("longer than a year", () => {
    expect(parseSeason({ from: "2027-01-01", to: "2028-01-03", price: "100" })).toEqual({ ok: false, errors: { to: "الموسم أطول من سنة" } });
  });
  test("missing dates and price", () => {
    const r = parseSeason({ from: "", to: "", price: "" });
    expect(r).toEqual({ ok: false, errors: { from: "اختر تاريخ البداية", to: "اختر تاريخ النهاية", price: "أدخل السعر بالريال، مثل 850" } });
  });
});
test("date rule", () => {
  expect(parseDateRule({ date: "2027-03-08", price: "3000" })).toEqual({ ok: true, data: { date: "2027-03-08", price: 300000 } });
  expect(parseDateRule({ date: "", price: "3000" })).toEqual({ ok: false, errors: { date: "اختر التاريخ" } });
});
test("caption and min nights", () => {
  expect(parseCaption("  المسبح  ")).toEqual({ ok: true, data: "المسبح" });
  expect(parseCaption("   ")).toEqual({ ok: true, data: null });
  expect(parseCaption("س".repeat(141))).toEqual({ ok: false, errors: { caption: "الوصف 140 حرفاً كحد أقصى" } });
  expect(parseMinNights("٢")).toEqual({ ok: true, data: 2 });
  expect(parseMinNights("0")).toEqual({ ok: false, errors: { min_nights: "الحد الأدنى بين 1 و30 ليلة" } });
});
test("database errors map to Arabic copy", () => {
  expect(dbErrorMessage({ code: "23P01", message: "conflicting key value violates exclusion constraint" })).toBe("تتداخل مع فترة أخرى");
  expect(dbErrorMessage({ message: "DAY_BOOKED" })).toBe("يوجد حجز في هذا اليوم");
  expect(dbErrorMessage({ message: "MIN_PHOTOS" })).toBe("يجب أن تبقى 3 صور على الأقل لشاليه قيد المراجعة أو نشط");
  expect(dbErrorMessage({ message: "SLUG_LOCKED" })).toBe("لا يمكن تغيير الرابط بعد إرسال الشاليه للمراجعة");
  expect(dbErrorMessage({ message: "IMAGE_SET_MISMATCH" })).toBe("تغيّرت الصور، أعدنا تحميلها");
  expect(dbErrorMessage({ message: "INCOMPLETE_PRICING" })).toBe("أدخل السعر الأساسي أو فترات الحجز");
  expect(dbErrorMessage({ message: "weird" })).toBe("حدث خطأ غير متوقع، حاول مرة أخرى");
});
