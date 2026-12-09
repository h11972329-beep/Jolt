import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("server-only", () => ({}));
const runPendingRefunds = vi.fn(async () => ({ sent: 1, failed: 0 }));
vi.mock("@/lib/payments/service.server", async (orig) => ({ ...(await orig<object>()), runPendingRefunds }));
const rpc = vi.fn(async () => ({ data: null, error: null }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ rpc }) }));
vi.mock("@/lib/auth/session.server", () => ({ requireRole: async () => ({ id: "u1" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { MoyasarGateway } from "@/lib/payments/moyasar";
import { paymentLine } from "@/lib/payments/copy";
import { PaymentCard } from "@/components/payments/payment-card";
import { PaymentsTable } from "@/components/admin/finance/payments-table";

const invoice = (status: string, payments: Record<string, unknown>[]) => ({
  id: "inv_1", status, amount: 35000, currency: "SAR", url: "u", metadata: { payment_id: "p-1" }, payments,
});
const fetchOf = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

test("a paid card payment inside a dead invoice is reported as paid_dead_invoice", async () => {
  const g = new MoyasarGateway("sk_test_x", fetchOf(invoice("expired", [{ id: "pay_1", status: "paid", amount: 35000, currency: "SAR", fee: 0, refunded: 0 }])));
  expect((await g.getPayment("inv_1")).status).toBe("paid_dead_invoice");
  const live = new MoyasarGateway("sk_test_x", fetchOf(invoice("paid", [{ id: "pay_1", status: "paid", amount: 35000, currency: "SAR", fee: 0, refunded: 0 }])));
  expect((await live.getPayment("inv_1")).status).toBe("paid");
});

test("startPayment makes the invoice expire with the hold", async () => {
  const { startPayment } = await vi.importActual<typeof import("@/lib/payments/service.server")>("@/lib/payments/service.server");
  const hold = new Date(Date.now() + 7 * 60e3).toISOString();
  const created: { expiresAt: Date }[] = [];
  const out = await startPayment("booking", "a".repeat(48), {
    testMode: true, baseUrl: "https://jolt.test",
    gateway: { async createPayment(i) { created.push(i); return { id: "inv_1", redirectUrl: "r" }; }, async getPayment() { throw new Error(); }, async refund() { throw new Error(); } },
    db: { async openPayment() { return { payment_id: "p-1", amount: 1, description: "d", reference: "R", expires_at: hold }; },
          async attachGatewayPayment() {} } as never,
  });
  expect(out).toEqual({ redirectUrl: "r" });
  expect(created[0].expiresAt.toISOString()).toBe(hold);
});

test("a late payment tells the guest the hold had ended and the money comes back", () => {
  expect(paymentLine({ status: "paid", reference: "P", amount: 100, late: true, refund_status: "pending", refunded: 0 }))
    .toMatchObject({ title: "انتهت مهلة الدفع وسيُعاد المبلغ" });
});

test("an expired hold with an unconfirmed attempt does not promise that nothing was charged", () => {
  const past = new Date(Date.now() - 1000).toISOString();
  render(<PaymentCard amount={100} holdUntil={past}
    payment={{ status: "initiated", reference: "P", amount: 100, late: false, refund_status: null, refunded: 0 }} />);
  expect(screen.queryByText(/لم يُخصم منك شيء/)).toBeNull();
  expect(screen.getByText(/إن كان قد خُصم منك مبلغ فسيُعاد تلقائياً/)).toBeInTheDocument();
});

test("owner and provider decisions send the refunds they create right away", async () => {
  const { decideBooking } = await import("@/app/owner/(manage)/bookings/actions");
  const { actOnOrder } = await import("@/app/provider/orders/actions");
  await decideBooking("b1", "reject", "");
  expect(runPendingRefunds).toHaveBeenCalledTimes(1);
  await actOnOrder("o1", "reject");
  expect(runPendingRefunds).toHaveBeenCalledTimes(2);
});

test("the refunds cron route needs the cron secret and runs the pending refunds", async () => {
  process.env.CRON_SECRET = "s3cret-value-for-test";
  const { GET } = await import("@/app/api/cron/refunds/route");
  runPendingRefunds.mockClear();
  expect((await GET(new Request("https://jolt.test/api/cron/refunds") as never)).status).toBe(401);
  expect(runPendingRefunds).not.toHaveBeenCalled();
  const ok = await GET(new Request("https://jolt.test/api/cron/refunds", { headers: { authorization: "Bearer s3cret-value-for-test" } }) as never);
  expect(ok.status).toBe(200);
  expect(runPendingRefunds).toHaveBeenCalledTimes(1);
});

test("admin sees a payment the gateway answered with a mismatch", () => {
  render(<PaymentsTable rows={[{ id: "1", reference: "PAY-M", purpose: "booking", gateway: "moyasar", status: "initiated", amount: 100, fee: 0,
    isTest: false, at: "2026-12-01T10:00:00Z", note: "AMOUNT_MISMATCH" }]} />);
  expect(screen.getByText("لا يطابق البوابة")).toBeInTheDocument();
});
