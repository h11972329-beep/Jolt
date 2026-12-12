import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Res = { data: unknown; error: { message: string } | null };
/** Every `.eq(column, value)` made on a payments query, keyed by its selected columns. */
const paymentFilters: { columns: string; eq: [string, unknown][] }[] = [];
/** A chainable PostgREST stand-in: `rows(table, columns)` answers each query when it is awaited. */
function client(rows: (table: string, columns: string) => Res) {
  return {
    from(table: string) {
      let columns = "";
      const eqs: [string, unknown][] = [];
      const q: Record<string, unknown> = {
        select(c: string) { columns = c; if (table === "payments") paymentFilters.push({ columns: c, eq: eqs }); return q; },
        eq(k: string, v: unknown) { eqs.push([k, v]); return q; },
        then(ok: (r: Res) => unknown) { return Promise.resolve(rows(table, columns)).then(ok); },
      };
      for (const m of ["or", "order", "limit", "in", "like"]) q[m] = () => q;
      return q;
    },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
  };
}

const REFUND = { id: "r1", payment_id: "p1", amount: 85000, reason: "late_payment", status: "pending", created_at: "2026-12-10T05:00:00Z",
  payment: { reference: "PAY-1", gateway: "bank_transfer", is_test: true, booking: { guest: { phone: "0555000226" } } } };

let failSubs = false;
const SUB = { id: "s1", reference: "SUB-ABC", amount: 20000, created_at: "2026-12-12T05:00:00Z",
  payer: { full_name: "مالك", email: "o@x.test" }, plan: { name: "بريميوم" },
  receipts: [{ file_path: "sub/u/old.pdf", superseded: true, created_at: "2026-12-12T05:00:00Z" },
             { file_path: "sub/u/new.pdf", superseded: false, created_at: "2026-12-12T06:00:00Z" }] };

// The admin's own session may not read refunds' customer_iban or customer_name (column grants, 0005).
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => client((table, columns) => {
    if (table === "refunds" && /customer_(iban|name)/.test(columns)) return { data: null, error: { message: "permission denied for table refunds" } };
    if (table === "payments" && columns.includes("plan:plans")) return failSubs ? { data: null, error: { message: "permission denied for table payments" } } : { data: [SUB], error: null };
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

describe("bank-transfer queues", () => {
  it("the guest-transfer queue only reads booking payments", async () => {
    const { loadAdminFinance } = await import("@/lib/admin/finance.server");
    paymentFilters.length = 0;
    await loadAdminFinance();
    const q = paymentFilters.find((f) => f.columns.includes("booking:bookings"));
    expect(q?.eq).toContainEqual(["purpose", "booking"]);
  });

  it("lists subscription receipts under review with owner, plan and the latest receipt", async () => {
    const { subscriptionTransfers } = await import("@/lib/admin/finance.server");
    paymentFilters.length = 0;
    const rows = await subscriptionTransfers();
    expect(rows).toEqual([{ paymentId: "s1", reference: "SUB-ABC", ownerName: "مالك", ownerEmail: "o@x.test", planName: "بريميوم",
      amount: 20000, receiptUrl: null, uploadedAt: "2026-12-12T06:00:00Z" }]);
    const q = paymentFilters.find((f) => f.columns.includes("plan:plans"));
    expect(q?.eq).toEqual(expect.arrayContaining([["purpose", "subscription"], ["status", "receipt_review"]]));
  });

  it("a refused subscription query is logged, not silently shown as an empty queue", async () => {
    const { subscriptionTransfers } = await import("@/lib/admin/finance.server");
    failSubs = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await subscriptionTransfers()).toEqual([]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    failSubs = false;
  });
});
