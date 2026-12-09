import { expect, test } from "vitest";
import { addMonths, monthGrid } from "@/lib/calendar/month";

test("December 2026 starts on Tuesday in a Sunday-first grid", () => {
  const g = monthGrid(2026, 12);
  expect(g[0]).toEqual([null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
  expect(g.every((w) => w.length === 7)).toBe(true);
  expect(g.flat().filter(Boolean)).toHaveLength(31);
  expect(g.at(-1)!.filter(Boolean).at(-1)).toBe("2026-12-31");
});
test("addMonths crosses years both ways", () => {
  expect(addMonths("2026-12", 1)).toBe("2027-01");
  expect(addMonths("2027-01", -1)).toBe("2026-12");
});

test("addDays crosses months and years", async () => {
  const { addDays } = await import("@/lib/calendar/month");
  expect(addDays("2027-02-27", 2)).toBe("2027-03-01");
  expect(addDays("2027-12-31", 14)).toBe("2028-01-14");
});
