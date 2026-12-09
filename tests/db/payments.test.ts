import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, db, expectDenied, expectError } from "./helpers";
import { guestOtp, guestPhone, onlineOrder, paidReadyBooking, premiumOwnerWithEnabledService } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key in ('stay_bookings', 'online_payments', 'services_marketplace')");
  await c?.end();
});

let gw = 0;
const gatewayId = () => `inv_${Date.now()}_${gw++}`;

type Opened = { payment_id: string; amount: string; description: string; reference: string };
const open = async (purpose: string, token: string): Promise<Opened> =>
  (await asService(c, () => c.query("select * from public.open_payment($1, $2)", [purpose, token]))).rows[0];
const attach = (payment: string, gid: string, isTest = false) =>
  asService(c, () => c.query("select public.attach_gateway_payment($1, $2, $3)", [payment, gid, isTest]));
const confirm = async (payment: string, gid: string, status: string, amount: number, currency = "SAR", fee = 0, cl = c): Promise<string> =>
  (await (async () => {
    await cl.query("begin");
    try {
      await cl.query("set local role service_role");
      const r = await cl.query("select public.confirm_payment($1, $2, $3, $4, $5, $6, $7) r",
        [payment, gid, status, amount, currency, fee, JSON.stringify({ id: gid, status })]);
      await cl.query("commit");
      return r;
    } catch (e) {
      await cl.query("rollback");
      throw e;
    }
  })()).rows[0].r;

/** open → attach → confirm paid; returns the payment id and the confirm result. */
async function pay(purpose: string, token: string, amount: number, fee = 0, isTest = false) {
  const p = await open(purpose, token);
  const gid = gatewayId();
  await attach(p.payment_id, gid, isTest);
  const result = await confirm(p.payment_id, gid, "paid", amount, "SAR", fee);
  return { payment: p.payment_id, gid, result };
}

const booking = async (id: string) => (await c.query("select * from public.bookings where id = $1", [id])).rows[0];
const order = async (id: string) => (await c.query("select * from public.service_orders where id = $1", [id])).rows[0];
const payment = async (id: string) => (await c.query("select * from public.payments where id = $1", [id])).rows[0];
const ledger = async (paymentId: string) =>
  (await c.query("select account, amount::int, ref_type from public.ledger_entries where ref_id = $1 order by id", [paymentId])).rows;
const notes = async (where: string, args: unknown[]) =>
  (await c.query(`select type, channel from public.notifications where ${where} order by created_at`, args)).rows;
const secondsFromNow = (t: Date) => (t.getTime() - Date.now()) / 1000;

test("online booking request starts pending_payment for 15 minutes; offline stays as before", async () => {
  const b = await paidReadyBooking(c);
  const row = await booking(b.id);
  expect(row.status).toBe("pending_payment");
  expect(Math.abs(secondsFromNow(row.hold_expires_at) - 900)).toBeLessThan(5);
  expect(await notes("user_id = $1", [b.owner])).toEqual([]); // the owner hears of it only once paid

  const phone = guestPhone();
  const code = await guestOtp(c, phone);
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const off = (await as(c, null, () => c.query(
    "select * from public.create_booking_request($1, $2, $3, null, 'سارة', $4, $5, 2, null, false)", [b.prop, day(50), day(51), phone, code]))).rows[0];
  expect(off.payment_required).toBe(false);
  const offRow = (await c.query("select * from public.bookings where tracking_token = $1", [off.tracking_token])).rows[0];
  expect(offRow.status).toBe("pending_approval");
  expect(Math.abs(secondsFromNow(offRow.hold_expires_at) - 86400)).toBeLessThan(5);

  const on = await (async () => {
    const ph = guestPhone();
    const cd = await guestOtp(c, ph);
    return (await as(c, null, () => c.query(
      "select * from public.create_booking_request($1, $2, $3, null, 'سارة', $4, $5, 2, null, true)", [b.prop, day(60), day(61), ph, cd]))).rows[0];
  })();
  expect(on.payment_required).toBe(true);

  await c.query("update public.feature_flags set enabled = false where key = 'online_payments'");
  const ph = guestPhone();
  const cd = await guestOtp(c, ph);
  await expectError(as(c, null, () => c.query(
    "select * from public.create_booking_request($1, $2, $3, null, 'سارة', $4, $5, 2, null, true)", [b.prop, day(70), day(71), ph, cd])), "PAYMENTS_CLOSED");
  const ph2 = guestPhone();
  const cd2 = await guestOtp(c, ph2);
  const off2 = (await as(c, null, () => c.query(
    "select * from public.create_booking_request($1, $2, $3, null, 'سارة', $4, $5, 2, null, false)", [b.prop, day(70), day(71), ph2, cd2]))).rows[0];
  expect(off2.payment_required).toBe(false);
  await c.query("update public.feature_flags set enabled = true where key = 'online_payments'");
});

test("confirm_payment advances an instant booking to confirmed and a request booking to pending_approval", async () => {
  const fee = 1000;
  const inst = await paidReadyBooking(c, { mode: "instant" });
  const p = await pay("booking", inst.token, inst.amount, fee);
  expect(p.result).toBe("paid");
  const pr = await payment(p.payment);
  expect(pr.status).toBe("paid");
  expect(pr.verified_at).not.toBeNull();
  expect(Number(pr.fee_amount)).toBe(fee);
  expect(await ledger(p.payment)).toEqual([
    { account: "gateway", amount: -(inst.amount - fee), ref_type: "payment" },
    { account: "fees", amount: -fee, ref_type: "payment" },
    { account: "guest_funds", amount: inst.amount, ref_type: "payment" },
  ]);
  const ib = await booking(inst.id);
  expect(ib.status).toBe("confirmed");
  expect(ib.payment_status).toBe("paid");
  expect(await notes("user_id = $1", [inst.owner])).toEqual([{ type: "booking_paid", channel: "in_app" }]);
  expect(await notes("phone = $1 and type <> 'otp'", [inst.phone])).toEqual([{ type: "booking_confirmed", channel: "sms" }]);

  const req = await paidReadyBooking(c, { mode: "request" });
  expect((await pay("booking", req.token, req.amount, fee)).result).toBe("paid");
  const rb = await booking(req.id);
  expect(rb.status).toBe("pending_approval");
  expect(rb.payment_status).toBe("paid");
  expect(Math.abs(secondsFromNow(rb.hold_expires_at) - 86400)).toBeLessThan(5);
  expect(await notes("phone = $1 and type <> 'otp'", [req.phone])).toEqual([{ type: "booking_received", channel: "sms" }]);
});

test("confirm_payment is idempotent and serialised", async () => {
  const b = await paidReadyBooking(c);
  const p = await open("booking", b.token);
  const gid = gatewayId();
  await attach(p.payment_id, gid);
  const c2 = await db();
  try {
    const results = await Promise.all([
      confirm(p.payment_id, gid, "paid", b.amount, "SAR", 500, c),
      confirm(p.payment_id, gid, "paid", b.amount, "SAR", 500, c2),
    ]);
    expect(results.sort()).toEqual(["noop", "paid"]);
  } finally {
    await c2.end();
  }
  expect(new Set((await c.query("select txn_id from public.ledger_entries where ref_id = $1", [p.payment_id])).rows.map((r) => r.txn_id)).size).toBe(1);
  expect(await notes("user_id = $1", [b.owner])).toHaveLength(1);
  expect(await confirm(p.payment_id, gid, "paid", b.amount, "SAR", 500)).toBe("noop");
});

test("confirm_payment refuses mismatches", async () => {
  const b = await paidReadyBooking(c);
  const p = await open("booking", b.token);
  const gid = gatewayId();
  await attach(p.payment_id, gid);
  await expectError(confirm(p.payment_id, gid, "paid", b.amount - 1), "AMOUNT_MISMATCH");
  await expectError(confirm(p.payment_id, gid, "paid", b.amount, "USD"), "AMOUNT_MISMATCH");
  await expectError(confirm(p.payment_id, "inv_other", "paid", b.amount), "GATEWAY_MISMATCH");
  expect((await payment(p.payment_id)).status).toBe("initiated");
  expect(await ledger(p.payment_id)).toEqual([]);
  expect((await booking(b.id)).status).toBe("pending_payment");
});

test("a failed payment leaves the hold; the guest can pay again", async () => {
  const b = await paidReadyBooking(c);
  const p = await open("booking", b.token);
  expect(Number(p.amount)).toBe(b.amount);
  expect(p.reference).toBe(b.reference);
  const gid = gatewayId();
  await attach(p.payment_id, gid);
  expect(await confirm(p.payment_id, gid, "failed", b.amount)).toBe("failed");
  expect((await payment(p.payment_id)).status).toBe("failed");
  expect((await booking(b.id)).status).toBe("pending_payment");
  const again = await open("booking", b.token);
  expect(again.payment_id).not.toBe(p.payment_id);
  expect((await open("booking", b.token)).payment_id).toBe(again.payment_id); // an unattached attempt is reused
});

test("a payment after the hold is refunded in full", async () => {
  const b = await paidReadyBooking(c);
  const p = await open("booking", b.token);
  const gid = gatewayId();
  await attach(p.payment_id, gid);
  await c.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [b.id]);
  await c.query("select public.expire_stale_bookings()");
  await expectError(open("booking", b.token), "NOT_PAYABLE");
  expect(await confirm(p.payment_id, gid, "paid", b.amount, "SAR", 300)).toBe("late_refund");
  expect((await payment(p.payment_id)).status).toBe("paid");
  const refunds = (await c.query("select amount::int, status, reason from public.refunds where payment_id = $1", [p.payment_id])).rows;
  expect(refunds).toEqual([{ amount: b.amount, status: "pending", reason: "late_payment" }]);
  expect((await booking(b.id)).status).toBe("expired");
});

test("online order: pending_payment until paid, then the provider's 15 minutes start", async () => {
  const o = await onlineOrder(c);
  const row = await order(o.id);
  expect(row.status).toBe("pending_payment");
  expect(row.payment_method).toBe("online");
  expect(Math.abs(secondsFromNow(row.pay_by) - 900)).toBeLessThan(5);
  expect(row.respond_by).toBeNull();
  expect(await notes("user_id = $1 and type like 'service_order%'", [o.m.provider.user])).toEqual([]);

  expect((await pay("service_order", o.token, o.amount, 875)).result).toBe("paid");
  const paid = await order(o.id);
  expect(paid.status).toBe("awaiting_provider");
  expect(Math.abs(secondsFromNow(paid.respond_by) - 900)).toBeLessThan(5);
  expect(await notes("user_id = $1 and type like 'service_order%'", [o.m.provider.user])).toEqual([{ type: "service_order_new", channel: "in_app" }]);

  const ph = guestPhone();
  const code = await guestOtp(c, ph);
  await expectError(as(c, null, () => c.query("select * from public.create_service_order_qr($1, $2, $3, 'online', 'سارة', $4, $5, null, false)",
    [o.m.prop, o.m.serviceId, new Date(Date.now() + 2 * 3600e3).toISOString(), ph, code])), "ONLINE_UNAVAILABLE");
});

test("unpaid online orders expire at pay_by without notifying the provider", async () => {
  const o = await onlineOrder(c);
  await c.query("set jolt.order_rpc = 'on'");
  await c.query("update public.service_orders set pay_by = now() - interval '1 minute' where id = $1", [o.id]);
  await c.query("reset jolt.order_rpc");
  await c.query("select public.expire_stale_orders()");
  expect((await order(o.id)).status).toBe("expired");
  expect(await notes("user_id = $1 and type like 'service_order%'", [o.m.provider.user])).toEqual([]);
  await expectError(open("service_order", o.token), "NOT_PAYABLE");
});

test("test payments mark their target is_test", async () => {
  const b = await paidReadyBooking(c);
  const p = await pay("booking", b.token, b.amount, 0, true);
  expect(p.result).toBe("paid");
  expect((await payment(p.payment)).is_test).toBe(true);
  expect((await booking(b.id)).is_test).toBe(true);
  expect((await c.query("select bool_and(is_test) t from public.ledger_entries where ref_id = $1", [p.payment])).rows[0].t).toBe(true);
});

test("only the server can open or confirm payments", async () => {
  const b = await paidReadyBooking(c);
  const p = await open("booking", b.token);
  for (const who of [null, b.owner]) {
    await expectDenied(as(c, who, () => c.query("select * from public.open_payment('booking', $1)", [b.token])));
    await expectDenied(as(c, who, () => c.query("select public.attach_gateway_payment($1, 'inv_x', false)", [p.payment_id])));
    await expectDenied(as(c, who, () => c.query("select public.confirm_payment($1, 'inv_x', 'paid', 1, 'SAR', 0, '{}')", [p.payment_id])));
  }
});

test("payment_for_target shows a guest only their own payment summary", async () => {
  const b = await paidReadyBooking(c);
  const get = async (t: string) => (await as(c, null, () => c.query("select public.payment_for_target($1) j", [t]))).rows[0].j;
  expect(await get(b.token)).toBeNull();
  const p = await pay("booking", b.token, b.amount, 100);
  const pr = await payment(p.payment);
  expect(await get(b.token)).toEqual({ status: "paid", reference: pr.reference, amount: b.amount, refund_status: null, refunded: 0 });
  expect(await get("f".repeat(48))).toBeNull();
  expect(await get("not-a-token")).toBeNull();

  const m = await premiumOwnerWithEnabledService(c);
  const o = await onlineOrder(c, m);
  await pay("service_order", o.token, o.amount);
  expect((await get(o.token)).status).toBe("paid");
});

test("the guest's tracking views carry the payment hold and state", async () => {
  const b = await paidReadyBooking(c);
  const view = async (fn: string, t: string) => (await as(c, null, () => c.query(`select public.${fn}($1) j`, [t]))).rows[0].j;
  const bv = await view("booking_by_token", b.token);
  expect(bv).toMatchObject({ status: "pending_payment", payment_status: "unpaid", booking_mode: "instant" });
  expect(Math.abs(secondsFromNow(new Date(bv.hold_expires_at)) - 900)).toBeLessThan(5);
  const o = await onlineOrder(c);
  const ov = await view("order_by_token", o.token);
  expect(ov).toMatchObject({ status: "pending_payment", payment_method: "online" });
  expect(Math.abs(secondsFromNow(new Date(ov.pay_by)) - 900)).toBeLessThan(5);
});
