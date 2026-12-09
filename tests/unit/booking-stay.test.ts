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
