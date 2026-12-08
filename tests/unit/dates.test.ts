import { formatDateAr, nightsBetween } from "@/lib/dates";

test("nightsBetween", () => expect(nightsBetween("2026-12-10", "2026-12-12")).toBe(2));
test("nightsBetween rejects non-positive ranges", () => {
  expect(() => nightsBetween("2026-12-12", "2026-12-12")).toThrow();
  expect(() => nightsBetween("2026-12-12", "2026-12-10")).toThrow();
});
test("formatDateAr uses Arabic weekday/month and Latin digits", () => {
  expect(formatDateAr("2026-12-10")).toBe("الخميس 10 ديسمبر 2026");
});
