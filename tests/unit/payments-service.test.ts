vi.mock("server-only", () => ({}));
import type { GatewayPayment, PaymentGateway } from "@/lib/payments/gateway";
import { GatewayError } from "@/lib/payments/gateway";
import { refreshTarget, runPendingRefunds, startPayment, syncPayment, type PaymentsDb, type PendingRefund } from "@/lib/payments/service.server";

const base = "https://jolt.test";

function fakeGateway(over: Partial<GatewayPayment> = {}, opts: { refundFails?: boolean } = {}) {
  const calls = { create: [] as unknown[], get: [] as string[], refund: [] as [string, number][] };
  const gw: PaymentGateway = {
    async createPayment(input) {
      calls.create.push(input);
      return { id: "inv_1", redirectUrl: "https://checkout.moyasar.com/invoices/inv_1" };
    },
    async getPayment(id) {
      calls.get.push(id);
      return { id, status: "paid", amount: 35000, currency: "SAR", fee: 875, cardPaymentId: "pay_ok", refunded: 0,
               metadata: { payment_id: "p-1" }, raw: { id }, ...over };
    },
    async refund(card, amount) {
      calls.refund.push([card, amount]);
      if (opts.refundFails) throw new GatewayError("timeout", 504);
      return { refundId: null, refundedTotal: amount, raw: { card } };
    },
  };
  return { gw, calls };
}

function fakeDb(over: Partial<PaymentsDb> = {}) {
  const calls: Record<string, unknown[][]> = {};
  const rec = (k: string, ...a: unknown[]) => { (calls[k] ??= []).push(a); };
  const db: PaymentsDb = {
    async openPayment(purpose, token) { rec("open", purpose, token); return { payment_id: "p-1", amount: 35000, description: "طلب", reference: "SRV-1", expires_at: new Date(Date.now() + 9e5).toISOString() }; },
    async attachGatewayPayment(...a) { rec("attach", ...a); },
    async confirmPayment(...a) { rec("confirm", ...a); return "paid"; },
    async paymentById(id) { rec("byId", id); return { id, gateway: "moyasar", gateway_payment_id: "inv_1", status: "initiated", booking_token: "b".repeat(48), order_token: null }; },
    async paymentByGatewayId(gid) { rec("byGid", gid); return null; },
    async pendingRefunds(pid) { rec("pending", pid); return []; },
    async markRefund(...a) { rec("mark", ...a); },
    async paymentsOfTarget() { return []; },
    ...over,
  };
  return { db, calls };
}

test("startPayment opens, creates and attaches; NOT_PAYABLE becomes a friendly error", async () => {
  const { db, calls } = fakeDb();
  const g = fakeGateway();
  const out = await startPayment("service_order", "a".repeat(48), { db, gateway: g.gw, testMode: true, baseUrl: base });
  expect(out).toEqual({ redirectUrl: "https://checkout.moyasar.com/invoices/inv_1" });
  expect(calls.open).toEqual([["service_order", "a".repeat(48)]]);
  expect(g.calls.create[0]).toMatchObject({
    amount: 35000, currency: "SAR", metadata: { payment_id: "p-1" },
    callbackUrl: `${base}/api/payments/moyasar`, successUrl: `${base}/pay/return?p=p-1`, backUrl: `${base}/pay/return?p=p-1`,
  });
  expect(calls.attach).toEqual([["p-1", "inv_1", true]]);

  const closed = fakeDb({ async openPayment() { throw new Error("NOT_PAYABLE"); } });
  const res = await startPayment("booking", "a".repeat(48), { db: closed.db, gateway: g.gw, testMode: true, baseUrl: base });
  expect(res).toEqual({ error: expect.stringContaining("انتهت مهلة الدفع") });
  expect(closed.calls.attach).toBeUndefined();
});

test("syncPayment refuses an invoice whose metadata names another payment", async () => {
  const { db, calls } = fakeDb();
  const g = fakeGateway({ metadata: { payment_id: "someone-else" } });
  expect(await syncPayment("p-1", { db, gateway: g.gw, testMode: true, baseUrl: base })).toBe("noop");
  expect(calls.confirm).toBeUndefined();
});

test("syncPayment confirms and then runs that payment's refunds", async () => {
  const refund: PendingRefund = { refund_id: "r-1", payment_id: "p-1", gateway: "moyasar", gateway_payment_id: "inv_1",
    card_payment_id: "pay_ok", amount: 35000, payment_amount: 35000, already_refunded: 0 };
  const { db, calls } = fakeDb({
    async confirmPayment(...a) { (calls.confirm ??= []).push(a); return "late_refund"; },
    async pendingRefunds(pid) { (calls.pending ??= []).push([pid]); return [refund]; },
  });
  const g = fakeGateway();
  expect(await syncPayment("p-1", { db, gateway: g.gw, testMode: true, baseUrl: base })).toBe("late_refund");
  expect(calls.confirm).toEqual([["p-1", "inv_1", "paid", 35000, "SAR", 875, { invoice: { id: "inv_1" }, card_payment_id: "pay_ok" }]]);
  expect(calls.pending).toEqual([["p-1"]]);
  expect(g.calls.refund).toEqual([["pay_ok", 35000]]);
  expect(calls.mark).toEqual([["r-1", true, null, 35000, { card: "pay_ok" }]]);

  const pending = fakeGateway({ status: "pending", cardPaymentId: null });
  const quiet = fakeDb();
  expect(await syncPayment("p-1", { db: quiet.db, gateway: pending.gw, testMode: true, baseUrl: base })).toBe("pending");
  expect(quiet.calls.confirm).toBeUndefined();
});

test("runPendingRefunds never refunds twice", async () => {
  const refund: PendingRefund = { refund_id: "r-1", payment_id: "p-1", gateway: "moyasar", gateway_payment_id: "inv_1",
    card_payment_id: "pay_ok", amount: 17500, payment_amount: 35000, already_refunded: 0 };
  const { db, calls } = fakeDb({ async pendingRefunds() { return [refund]; } });
  const g = fakeGateway({ refunded: 17500 }); // Moyasar already refunded it (our earlier call timed out after it went through)
  expect(await runPendingRefunds(undefined, { db, gateway: g.gw, testMode: true, baseUrl: base })).toEqual({ sent: 1, failed: 0 });
  expect(g.calls.refund).toEqual([]);
  expect(calls.mark).toEqual([["r-1", true, null, 17500, { already_refunded: true, refunded: 17500 }]]);
});

test("a refund failure is recorded and retried later", async () => {
  const refund: PendingRefund = { refund_id: "r-1", payment_id: "p-1", gateway: "moyasar", gateway_payment_id: "inv_1",
    card_payment_id: "pay_ok", amount: 35000, payment_amount: 35000, already_refunded: 0 };
  const { db, calls } = fakeDb({ async pendingRefunds() { return [refund]; } });
  const g = fakeGateway({}, { refundFails: true });
  expect(await runPendingRefunds(undefined, { db, gateway: g.gw, testMode: true, baseUrl: base })).toEqual({ sent: 0, failed: 1 });
  expect(calls.mark).toEqual([["r-1", false, null, null, { error: "timeout" }]]);
});

test("refreshTarget syncs attempts older than 10 s and sends the refunds of paid ones", async () => {
  const old = new Date(Date.now() - 60_000).toISOString();
  const fresh = new Date().toISOString();
  const { db, calls } = fakeDb({
    async paymentsOfTarget(purpose, token) {
      (calls.ofTarget ??= []).push([purpose, token]);
      return [
        { id: "p-1", status: "initiated", gateway_payment_id: "inv_1", created_at: old },
        { id: "p-2", status: "initiated", gateway_payment_id: "inv_2", created_at: fresh },
        { id: "p-3", status: "initiated", gateway_payment_id: null, created_at: old },
        { id: "p-4", status: "paid", gateway_payment_id: "inv_4", created_at: old },
      ];
    },
  });
  await refreshTarget("booking", "b".repeat(48), { db, gateway: fakeGateway().gw, testMode: true, baseUrl: base });
  expect(calls.ofTarget).toEqual([["booking", "b".repeat(48)]]);
  expect(calls.byId).toEqual([["p-1"]]); // only the attached attempt older than 10 s is synced
  expect(calls.pending).toEqual([["p-1"], ["p-4"]]);
});
