import { formatSAR, splitByRatio, toHalalas } from "@/lib/money";

test("toHalalas parses plain and decimal amounts", () => {
  expect(toHalalas("300")).toBe(30000);
  expect(toHalalas("300.5")).toBe(30050);
  expect(toHalalas(12.25)).toBe(1225);
});
test("toHalalas parses Arabic digits", () => expect(toHalalas("٣٠٠")).toBe(30000));
test("toHalalas rejects 3 decimals", () => expect(() => toHalalas("1.234")).toThrow(RangeError));
test("toHalalas rejects negatives and garbage", () => {
  expect(() => toHalalas("-5")).toThrow(RangeError);
  expect(() => toHalalas("abc")).toThrow(RangeError);
});
test("formatSAR", () => {
  expect(formatSAR(30000)).toBe("300 ر.س");
  expect(formatSAR(1234550)).toBe("12,345.50 ر.س");
});
test("splitByRatio preserves total", () => {
  const parts = splitByRatio(750, [7333, 2667]);
  expect(parts.reduce((a, b) => a + b, 0)).toBe(750);
  expect(parts).toEqual([550, 200]);
});
test("splitByRatio with zero weight part", () => {
  expect(splitByRatio(30000, [7333, 2667, 0])).toEqual([21999, 8001, 0]);
});

test("splitByRatio rejects non-integer totals and negative weights", () => {
  expect(() => splitByRatio(100.5, [1, 1])).toThrow(RangeError);
  expect(() => splitByRatio(100, [2, -1])).toThrow(RangeError);
});
