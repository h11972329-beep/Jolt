import { expect, test } from "vitest";
import { formatDuration } from "@/lib/duration";

test("hours follow Arabic number agreement", () => {
  expect(formatDuration(60)).toBe("ساعة");
  expect(formatDuration(120)).toBe("ساعتان");
  expect(formatDuration(180)).toBe("3 ساعات");
  expect(formatDuration(600)).toBe("10 ساعات");
  expect(formatDuration(660)).toBe("11 ساعة");
  expect(formatDuration(1440)).toBe("24 ساعة");
});

test("minutes follow Arabic number agreement", () => {
  expect(formatDuration(1)).toBe("دقيقة");
  expect(formatDuration(2)).toBe("دقيقتان");
  expect(formatDuration(5)).toBe("5 دقائق");
  expect(formatDuration(40)).toBe("40 دقيقة");
});

test("hours and minutes together", () => {
  expect(formatDuration(90)).toBe("ساعة و30 دقيقة");
  expect(formatDuration(150)).toBe("ساعتان و30 دقيقة");
  expect(formatDuration(185)).toBe("3 ساعات و5 دقائق");
});
