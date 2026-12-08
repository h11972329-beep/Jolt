import { describe, expect, it } from "vitest";
import { occupancyPct } from "@/lib/owner/occupancy";

describe("occupancyPct", () => {
  it("rounds booked over open nights to a whole percent", () => expect(occupancyPct(9, 30)).toBe(30));
  it("is 0 when there are no open nights", () => expect(occupancyPct(0, 0)).toBe(0));
  it("caps at 100", () => expect(occupancyPct(40, 30)).toBe(100));
});
