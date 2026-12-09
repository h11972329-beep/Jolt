import { GatewayError } from "@/lib/payments/gateway";
import { MoyasarGateway } from "@/lib/payments/moyasar";

type Call = { url: string; init: RequestInit };
function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fn, calls };
}
const invoice = (status: string, payments: Record<string, unknown>[]) => ({
  id: "inv_1", status, amount: 35000, currency: "SAR", url: "https://checkout.moyasar.com/invoices/inv_1",
  metadata: { payment_id: "p-1" }, payments,
});

test("createPayment posts an invoice with basic auth and halalas", async () => {
  const f = fakeFetch(201, invoice("initiated", []));
  const gw = new MoyasarGateway("sk_test_x", f.fn);
  const expiresAt = new Date("2026-12-09T10:15:00Z");
  const out = await gw.createPayment({
    amount: 35000, currency: "SAR", description: "طلب خدمة", metadata: { payment_id: "p-1" },
    callbackUrl: "https://jolt.test/api/payments/moyasar", successUrl: "https://jolt.test/pay/return?p=p-1",
    backUrl: "https://jolt.test/pay/return?p=p-1", expiresAt,
  });
  expect(out).toEqual({ id: "inv_1", redirectUrl: "https://checkout.moyasar.com/invoices/inv_1" });
  const [call] = f.calls;
  expect(call.url).toBe("https://api.moyasar.com/v1/invoices");
  expect(call.init.method).toBe("POST");
  expect(new Headers(call.init.headers).get("authorization")).toBe(`Basic ${Buffer.from("sk_test_x:").toString("base64")}`);
  expect(JSON.parse(String(call.init.body))).toEqual({
    amount: 35000, currency: "SAR", description: "طلب خدمة", metadata: { payment_id: "p-1" },
    callback_url: "https://jolt.test/api/payments/moyasar", success_url: "https://jolt.test/pay/return?p=p-1",
    back_url: "https://jolt.test/pay/return?p=p-1", expired_at: "2026-12-09T10:15:00.000Z",
  });
  expect(call.init.signal).toBeInstanceOf(AbortSignal);
});

test("getPayment picks the paid payment and checks metadata", async () => {
  const paid = fakeFetch(200, invoice("paid", [
    { id: "pay_failed", status: "failed", amount: 35000, fee: 0, refunded: 0, currency: "SAR" },
    { id: "pay_ok", status: "paid", amount: 35000, fee: 875, refunded: 0, currency: "SAR" },
  ]));
  const g = await new MoyasarGateway("sk_test_x", paid.fn).getPayment("inv_1");
  expect(paid.calls[0].url).toBe("https://api.moyasar.com/v1/invoices/inv_1");
  expect(g).toMatchObject({ id: "inv_1", status: "paid", amount: 35000, currency: "SAR", fee: 875, cardPaymentId: "pay_ok",
    refunded: 0, metadata: { payment_id: "p-1" } });

  const refunded = fakeFetch(200, invoice("paid", [{ id: "pay_ok", status: "refunded", amount: 35000, fee: 875, refunded: 35000 }]));
  expect(await new MoyasarGateway("sk_test_x", refunded.fn).getPayment("inv_1")).toMatchObject({ status: "paid", refunded: 35000 });

  const failed = fakeFetch(200, invoice("expired", [{ id: "pay_failed", status: "failed", amount: 35000 }]));
  expect(await new MoyasarGateway("sk_test_x", failed.fn).getPayment("inv_1")).toMatchObject({ status: "failed", cardPaymentId: null });

  const retrying = fakeFetch(200, invoice("initiated", [{ id: "pay_failed", status: "failed", amount: 35000 }]));
  expect((await new MoyasarGateway("sk_test_x", retrying.fn).getPayment("inv_1")).status).toBe("pending");

  const fresh = fakeFetch(200, invoice("initiated", []));
  expect((await new MoyasarGateway("sk_test_x", fresh.fn).getPayment("inv_1")).status).toBe("pending");
});

test("refund posts the amount to the card payment", async () => {
  const f = fakeFetch(200, { id: "pay_ok", status: "refunded", amount: 35000, refunded: 17500 });
  const out = await new MoyasarGateway("sk_test_x", f.fn).refund("pay_ok", 17500);
  expect(f.calls[0].url).toBe("https://api.moyasar.com/v1/payments/pay_ok/refund");
  expect(f.calls[0].init.method).toBe("POST");
  expect(JSON.parse(String(f.calls[0].init.body))).toEqual({ amount: 17500 });
  expect(out).toMatchObject({ refundedTotal: 17500 });
});

test("refund keeps Moyasar's refund reference as the gateway refund id", async () => {
  const f = fakeFetch(200, { id: "pay_ok", status: "refunded", amount: 35000, refunded: 17500,
                             source: { type: "creditcard", refund_reference: "992634371919" } });
  expect(await new MoyasarGateway("sk_test_x", f.fn).refund("pay_ok", 17500)).toMatchObject({ refundId: "992634371919" });
  const bare = fakeFetch(200, { id: "pay_ok", status: "refunded", amount: 35000, refunded: 17500 });
  expect(await new MoyasarGateway("sk_test_x", bare.fn).refund("pay_ok", 17500)).toMatchObject({ refundId: null });
});

test("non-2xx answers throw GatewayError with Moyasar's message", async () => {
  const f = fakeFetch(400, { type: "invalid_request_error", message: "Amount must be positive" });
  const err = await new MoyasarGateway("sk_test_x", f.fn).getPayment("inv_1").catch((e) => e);
  expect(err).toBeInstanceOf(GatewayError);
  expect(err.message).toBe("Amount must be positive");
  expect(err.status).toBe(400);
});
