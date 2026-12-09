import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, db, expectDenied, expectError } from "./helpers";
import { onlineOrder, paidReadyBooking, payTarget } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key in ('stay_bookings', 'online_payments', 'services_marketplace')");
  await c?.end();
});

const svc = <T = Record<string, unknown>>(sql: string, args: unknown[] = []) =>
  asService(c, async () => (await c.query(sql, args)).rows as T[]);
const refunds = async (payment: string) =>
  (await c.query("select id, amount::int, status, reason from public.refunds where payment_id = $1 order by created_at", [payment])).rows;
const lines = async (payment: string, memo: string) =>
  (await c.query("select account, amount::int from public.ledger_entries where ref_id = $1 and memo like $2 order by id", [payment, `${memo}%`]))
    .rows.map((r) => [r.account, r.amount]);
const payment = async (id: string) => (await c.query("select * from public.payments where id = $1", [id])).rows[0];
const booking = async (id: string) => (await c.query("select * from public.bookings where id = $1", [id])).rows[0];
const act = (who: string, id: string, action: string) =>
  as(c, who, () => c.query("select public.provider_order_action($1, $2, null) r", [id, action]));
const markOk = (refund: string, total: number) =>
  svc("select public.mark_refund($1, true, $2, $3, '{}')", [refund, `rf_${refund.slice(0, 8)}`, total]);
/** Moves a booking's stay to start `days` Riyadh days from today, for two nights. */
const stayIn = (id: string, days: number) => c.query(
  `update public.bookings set stay = tstzrange(((public.riyadh_today() + $2::int) + time '16:00') at time zone 'Asia/Riyadh',
                                               ((public.riyadh_today() + $2::int + 2) + time '12:00') at time zone 'Asia/Riyadh', '[)')
   where id = $1`, [id, days]);
const POLICY = JSON.stringify([{ days_before: 7, refund_pct: 100 }, { days_before: 3, refund_pct: 50 }, { days_before: 0, refund_pct: 0 }]);

test("owner rejecting a paid request booking refunds it in full", async () => {
  const b = await paidReadyBooking(c, { mode: "request" });
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount, 1000);
  await as(c, b.owner, () => c.query("select public.owner_decide_booking($1, 'reject', null)", [b.id]));
  const [r] = await refunds(pid);
  expect(r).toMatchObject({ amount: b.amount, status: "pending" });

  const pending = await svc<{ refund_id: string; card_payment_id: string; amount: string; payment_amount: string; already_refunded: string }>(
    "select * from public.pending_refunds($1)", [pid]);
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatchObject({ refund_id: r.id, amount: String(b.amount), payment_amount: String(b.amount), already_refunded: "0" });
  expect(pending[0].card_payment_id).toMatch(/^pay_inv_fx_/);

  await markOk(r.id, b.amount);
  expect((await refunds(pid))[0].status).toBe("sent");
  expect((await payment(pid)).status).toBe("refunded");
  expect(await lines(pid, "refund")).toEqual([["guest_funds", -b.amount], ["gateway", b.amount]]);
  expect((await booking(b.id)).payment_status).toBe("refunded");
  expect((await c.query("select type from public.notifications where phone = $1 and type = 'refund_sent'", [b.phone])).rowCount).toBe(1);
  await markOk(r.id, b.amount); // a repeated report changes nothing
  expect(await lines(pid, "refund")).toHaveLength(2);
  expect(await svc("select * from public.pending_refunds($1)", [pid])).toEqual([]);
});

test("owner cancelling a paid confirmed booking and a paid request expiring both refund in full", async () => {
  const b = await paidReadyBooking(c, { mode: "instant" });
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount);
  await as(c, b.owner, () => c.query("select public.owner_decide_booking($1, 'cancel', null)", [b.id]));
  expect(await refunds(pid)).toMatchObject([{ amount: b.amount, status: "pending" }]);

  const r = await paidReadyBooking(c, { mode: "request" });
  const { payment: rid } = await payTarget(c, "booking", r.token, r.amount);
  await c.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [r.id]);
  await svc("select public.expire_stale_bookings()");
  expect((await booking(r.id)).status).toBe("expired");
  expect(await refunds(rid)).toMatchObject([{ amount: r.amount, status: "pending" }]);
});

test("provider rejecting or not answering a paid order refunds it in full", async () => {
  const o = await onlineOrder(c);
  const { payment: pid } = await payTarget(c, "service_order", o.token, o.amount, 875);
  await act(o.m.provider.user, o.id, "reject");
  expect(await refunds(pid)).toMatchObject([{ amount: 35000, status: "pending" }]);

  const late = await onlineOrder(c, o.m);
  const { payment: lid } = await payTarget(c, "service_order", late.token, late.amount, 875);
  await c.query("set jolt.order_rpc = 'on'");
  await c.query("update public.service_orders set respond_by = now() - interval '1 minute' where id = $1", [late.id]);
  await c.query("reset jolt.order_rpc");
  await svc("select public.expire_stale_orders()");
  expect(await refunds(lid)).toMatchObject([{ amount: 35000, status: "pending" }]);
});

async function completeOrder(o: Awaited<ReturnType<typeof onlineOrder>>) {
  for (const a of ["accept", "on_the_way", "arrived", "complete"]) await act(o.m.provider.user, o.id, a);
}

test("completing a paid order earns it with the fee split", async () => {
  const o = await onlineOrder(c);
  const { payment: pid } = await payTarget(c, "service_order", o.token, o.amount, 875);
  await completeOrder(o);
  const alloc = (await c.query("select beneficiary_type, beneficiary_id, gross::int, fee_share::int, net::int from public.payment_allocations where payment_id = $1 order by beneficiary_type",
    [pid])).rows;
  expect(alloc).toEqual([
    { beneficiary_type: "owner", beneficiary_id: o.m.owner, gross: 8001, fee_share: 200, net: 7801 },
    { beneficiary_type: "provider", beneficiary_id: o.m.provider.providerId, gross: 26999, fee_share: 675, net: 26324 },
  ]);
  expect(await lines(pid, "earned")).toEqual([
    ["guest_funds", -35000], ["fees", 875], [`owner:${o.m.owner}`, 7801], [`provider:${o.m.provider.providerId}`, 26324],
  ]);
  expect((await c.query("select 1 from public.ledger_entries where ref_id = $1 and account like 'cash_receivable:%'", [o.id])).rowCount).toBe(0);
  expect((await c.query("select owner_amount::int from public.commissions where service_order_id = $1", [o.id])).rows[0].owner_amount).toBe(8001);
});

test("fixed fee bearer", async () => {
  const o = await onlineOrder(c);
  await c.query("set jolt.order_rpc = 'on'");
  await c.query(`update public.service_orders set commission_snapshot = jsonb_set(commission_snapshot, '{fee_bearer}', '{"mode":"fixed","owner_pct":5000}') where id = $1`, [o.id]);
  await c.query("reset jolt.order_rpc");
  const { payment: pid } = await payTarget(c, "service_order", o.token, o.amount, 875);
  await completeOrder(o);
  const fees = (await c.query("select beneficiary_type, fee_share::int from public.payment_allocations where payment_id = $1 order by beneficiary_type", [pid])).rows;
  expect(fees).toEqual([{ beneficiary_type: "owner", fee_share: 437 }, { beneficiary_type: "provider", fee_share: 438 }]);
});

test("a paid stay is earned at check-out and the booking completes", async () => {
  const b = await paidReadyBooking(c);
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount, 1500);
  await c.query("update public.bookings set stay = tstzrange(now() - interval '2 days', now() - interval '1 hour', '[)') where id = $1", [b.id]);
  expect((await svc<{ n: number }>("select public.complete_finished_stays() n"))[0].n).toBeGreaterThanOrEqual(1);
  expect((await booking(b.id)).status).toBe("completed");
  expect(await lines(pid, "earned")).toEqual([["guest_funds", -b.amount], ["fees", 1500], [`owner:${b.owner}`, b.amount - 1500]]);
  await svc("select public.complete_finished_stays()");
  expect(await lines(pid, "earned")).toHaveLength(3);
});

test("guest cancellation follows the snapshot policy", async () => {
  const fee = 1200;
  const cancel = (token: string, confirm: boolean) =>
    as(c, null, async () => (await c.query("select public.guest_cancel_booking($1, $2) j", [token, confirm])).rows[0].j);

  const b = await paidReadyBooking(c);
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount, fee);
  await c.query("update public.bookings set cancellation_policy_snapshot = $2 where id = $1", [b.id, POLICY]);
  await stayIn(b.id, 5);
  const half = Math.floor(b.amount / 2);
  expect(await cancel(b.token, false)).toEqual({ pct: 50, refund: half, paid: b.amount });
  expect((await booking(b.id)).status).toBe("confirmed"); // a preview changes nothing
  expect(await cancel(b.token, true)).toEqual({ pct: 50, refund: half, paid: b.amount });
  expect((await booking(b.id)).status).toBe("cancelled");
  expect(await refunds(pid)).toMatchObject([{ amount: half, status: "pending", reason: "guest_cancelled" }]);
  expect(await lines(pid, "earned")).toEqual([["guest_funds", -(b.amount - half)], ["fees", fee], [`owner:${b.owner}`, b.amount - half - fee]]);
  await expectError(cancel(b.token, true), "NOT_CANCELLABLE");

  const far = await paidReadyBooking(c);
  await payTarget(c, "booking", far.token, far.amount, fee);
  await c.query("update public.bookings set cancellation_policy_snapshot = $2 where id = $1", [far.id, POLICY]);
  await stayIn(far.id, 10);
  expect(await cancel(far.token, false)).toMatchObject({ pct: 100, refund: far.amount });

  const near = await paidReadyBooking(c);
  const { payment: nid } = await payTarget(c, "booking", near.token, near.amount, fee);
  await c.query("update public.bookings set cancellation_policy_snapshot = $2 where id = $1", [near.id, POLICY]);
  await stayIn(near.id, 1);
  expect(await cancel(near.token, true)).toMatchObject({ pct: 0, refund: 0 });
  expect(await refunds(nid)).toEqual([]);
  expect(await lines(nid, "earned")).toEqual([["guest_funds", -near.amount], ["fees", fee], [`owner:${near.owner}`, near.amount - fee]]);

  const unpaid = await paidReadyBooking(c);
  await expectError(cancel(unpaid.token, false), "NOT_CANCELLABLE");
  const started = await paidReadyBooking(c);
  await payTarget(c, "booking", started.token, started.amount);
  await c.query("update public.bookings set stay = tstzrange(now() - interval '1 hour', now() + interval '1 day', '[)') where id = $1", [started.id]);
  await expectError(cancel(started.token, false), "NOT_CANCELLABLE");
});

test("earn_payment is idempotent", async () => {
  const o = await onlineOrder(c);
  const { payment: pid } = await payTarget(c, "service_order", o.token, o.amount, 875);
  await completeOrder(o);
  await svc("select public.earn_payment($1)", [pid]);
  await svc("select public.earn_payment($1)", [pid]);
  expect((await c.query("select count(*)::int n from public.payment_allocations where payment_id = $1", [pid])).rows[0].n).toBe(2);
  expect(await lines(pid, "earned")).toHaveLength(4);
});

test("refunds can never exceed the amount paid", async () => {
  const b = await paidReadyBooking(c);
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount);
  await expectError(svc("select public.request_refund($1, $2, 'test')", [pid, b.amount + 1]), "REFUND_TOO_LARGE");
  await svc("select public.request_refund($1, $2, 'test')", [pid, b.amount - 100]);
  await expectError(svc("select public.request_refund($1, 101, 'test')", [pid]), "REFUND_TOO_LARGE");
  await svc("select public.request_refund($1, 100, 'test')", [pid]);
  const [first, second] = await refunds(pid);
  await markOk(first.id, b.amount - 100);
  expect((await payment(pid)).status).toBe("partially_refunded");
  await markOk(second.id, b.amount);
  expect((await payment(pid)).status).toBe("refunded");
});

test("a failed refund stays retryable", async () => {
  const b = await paidReadyBooking(c);
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount);
  await svc("select public.request_refund($1, $2, 'test')", [pid, b.amount]);
  const [r] = await refunds(pid);
  await svc("select public.mark_refund($1, false, null, null, $2)", [r.id, JSON.stringify({ message: "timeout" })]);
  expect((await refunds(pid))[0].status).toBe("failed");
  expect(await svc("select * from public.pending_refunds($1)", [pid])).toHaveLength(1);
  expect(await lines(pid, "refund")).toEqual([]);
});

test("only the server marks refunds", async () => {
  const b = await paidReadyBooking(c);
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount);
  for (const who of [null, b.owner]) {
    await expectDenied(as(c, who, () => c.query("select public.request_refund($1, 100, 'x')", [pid])));
    await expectDenied(as(c, who, () => c.query("select * from public.pending_refunds(null)")));
    await expectDenied(as(c, who, () => c.query("select public.mark_refund($1, true, 'x', 1, '{}')", [pid])));
    await expectDenied(as(c, who, () => c.query("select public.earn_payment($1)", [pid])));
    await expectDenied(as(c, who, () => c.query("select public.complete_finished_stays()")));
  }
});

test("pending_refunds claims what it returns, so two runners never send the same refund", async () => {
  const b = await paidReadyBooking(c);
  const { payment: pid } = await payTarget(c, "booking", b.token, b.amount);
  await svc("select public.request_refund($1, 1000, 'test')", [pid]);
  expect(await svc("select * from public.pending_refunds($1)", [pid])).toHaveLength(1);
  expect(await svc("select * from public.pending_refunds($1)", [pid])).toEqual([]); // claimed by the first runner
  const [r] = await refunds(pid);
  await svc("select public.mark_refund($1, false, null, null, '{}')", [r.id]);
  expect(await svc("select * from public.pending_refunds($1)", [pid])).toHaveLength(1); // a failure releases the claim
  await c.query("update public.refunds set claimed_at = now() - interval '3 minutes' where id = $1", [r.id]);
  expect(await svc("select * from public.pending_refunds($1)", [pid])).toHaveLength(1); // a stale claim expires
});
