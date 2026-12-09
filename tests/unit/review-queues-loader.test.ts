import { expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/public", () => ({ storagePublicBase: () => "https://x/storage/v1/object/public" }));
const selects: string[] = [];
let providersResult: { data: unknown; error: unknown } = { data: [], error: null };
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["eq", "not", "order"]) q[m] = () => q;
      q.select = (cols: string) => { selects.push(cols); return q; };
      q.limit = async () => (table === "service_providers" ? providersResult : { data: [], error: null });
      return q;
    },
  }),
}));

const { loadReviewQueues } = await import("@/lib/admin/review.server");

test("the provider's base city is embedded by its own foreign key (cities is reachable twice)", async () => {
  providersResult = { data: [], error: null };
  await loadReviewQueues();
  expect(selects.find((s) => s.includes("business_name"))).toContain("cities!service_providers_base_city_id_fkey(name_ar)");
});

test("a failed query is an error, never an empty queue", async () => {
  providersResult = { data: null, error: { code: "PGRST201", message: "more than one relationship" } };
  await expect(loadReviewQueues()).rejects.toThrow(/PGRST201|relationship/);
});
