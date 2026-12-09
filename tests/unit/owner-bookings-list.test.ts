import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const calls: string[] = [];
let rows: unknown[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => {
    const q: Record<string, unknown> = {};
    for (const m of ["from", "select", "eq", "overlaps", "in", "order"]) q[m] = (...a: unknown[]) => { calls.push(m); void a; return q; };
    q.limit = async () => ({ data: rows });
    return q;
  },
}));

const { listOwnerBookings } = await import("@/lib/owner/bookings.server");
const raw = (reference: string, from: string, status = "pending_approval") => ({
  id: reference, reference, status, stay: `["${from} 13:00:00+00","2027-12-31 09:00:00+00")`, nights: 1, total: 100000,
  source: "web", guest: { name: "س", phone: "0551230001" }, period: null,
});

describe("listOwnerBookings", () => {
  beforeEach(() => { calls.length = 0; });

  test("open requests are listed whatever month they fall in, soonest arrival first", async () => {
    rows = [raw("B", "2027-03-01"), raw("A", "2027-01-10")];
    const out = await listOwnerBookings("p1", "open", "2026-12");
    expect(calls).not.toContain("overlaps");
    expect(calls).toContain("in");
    expect(out.map((r) => r.reference)).toEqual(["A", "B"]);
  });

  test("other filters stay scoped to the chosen month", async () => {
    rows = [];
    await listOwnerBookings("p1", "all", "2026-12");
    expect(calls).toContain("overlaps");
  });
});
