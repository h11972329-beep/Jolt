import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Res = { data: unknown; error: { message: string } | null };
/** A chainable PostgREST stand-in: `rows(table, columns)` answers each query when it is awaited. */
function client(rows: (table: string, columns: string) => Res) {
  return {
    from(table: string) {
      let columns = "";
      const q: Record<string, unknown> = {
        select(c: string) { columns = c; return q; },
        then(ok: (r: Res) => unknown) { return Promise.resolve(rows(table, columns)).then(ok); },
      };
      for (const m of ["or", "order", "limit", "in", "eq", "like"]) q[m] = () => q;
      return q;
    },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
  };
}

const REFUND = { id: "r1", payment_id: "p1", amount: 85000, reason: "late_payment", status: "pending", created_at: "2026-12-10T05:00:00Z",
  payment: { reference: "PAY-1", gateway: "bank_transfer", is_test: true, booking: { guest: { phone: "0555000226" } } } };

// The admin's own session may not read refunds' customer_iban or customer_name (column grants, 0005).
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => client((table, columns) => {
    if (table === "refunds" && /customer_(iban|name)/.test(columns)) return { data: null, error: { message: "permission denied for table refunds" } };
    return { data: table === "refunds" ? [REFUND] : [], error: null };
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabase: () => client((table) => ({
    data: table === "refunds" ? [{ id: "r1", customer_iban: "SA0380000000608010167519", customer_name: "ضيف تجريبي" }] : [], error: null,
  })),
}));
vi.mock("@/lib/payments/bank-transfer.server", () => ({ receiptSignedUrl: async () => null }));

describe("loadAdminFinance refunds", () => {
  it("lists pending refunds with the guest's IBAN, read by the server and not the admin's session", async () => {
    const { loadAdminFinance } = await import("@/lib/admin/finance.server");
    const f = await loadAdminFinance();
    expect(f.refunds).toHaveLength(1);
    expect(f.refunds[0]).toMatchObject({ id: "r1", reference: "PAY-1", gateway: "bank_transfer", guestPhone: "0555000226",
      customerIban: "SA0380000000608010167519", customerName: "ضيف تجريبي" });
  });
});
