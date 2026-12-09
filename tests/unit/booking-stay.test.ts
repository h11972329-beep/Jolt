import { formatStayRange, maskPhone, nightsLabel } from "@/lib/booking/stay";

test("nights in Arabic", () => {
  expect([1, 2, 3, 10, 11].map(nightsLabel)).toEqual(["ليلة واحدة", "ليلتان", "3 ليالٍ", "10 ليالٍ", "11 ليلة"]);
});

test("stay range reads weekday, day and month, year once at the end", () => {
  expect(formatStayRange("2027-03-04", "2027-03-06")).toBe("الخميس 4 مارس ← السبت 6 مارس 2027");
});

test("phone masking keeps the prefix and the last four", () => {
  expect(maskPhone("0501234567")).toBe("050•••4567");
});

test("clock times read as Arabic 12-hour", async () => {
  const { formatClock } = await import("@/lib/booking/stay");
  expect(formatClock("16:00:00")).toBe("4:00 م");
  expect(formatClock("08:30")).toBe("8:30 ص");
});

test("cancellation rules become sentences, most generous first", async () => {
  const { policyLines } = await import("@/lib/booking/stay");
  expect(policyLines([{ days_before: 3, refund_pct: 50 }, { days_before: 7, refund_pct: 100 }])).toEqual([
    "استرداد 100% عند الإلغاء قبل 7 أيام أو أكثر من الوصول",
    "استرداد 50% عند الإلغاء قبل 3 أيام أو أكثر من الوصول",
  ]);
  expect(policyLines(null)).toEqual([]);
});

test("a Postgres stay range becomes Riyadh-local check-in/out", async () => {
  const { parseStay } = await import("@/lib/booking/stay");
  expect(parseStay('["2027-03-03 13:00:00+00","2027-03-05 09:00:00+00")')).toEqual({ checkIn: "2027-03-03T16:00", checkOut: "2027-03-05T12:00" });
  expect(parseStay("[2027-03-03T13:00:00+00:00,2027-03-05T09:00:00+00:00)")).toEqual({ checkIn: "2027-03-03T16:00", checkOut: "2027-03-05T12:00" });
});
