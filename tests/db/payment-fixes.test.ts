import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, db, expectError } from "./helpers";
import { paidReadyBooking, payTarget } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key in ('stay_bookings', 'online_payments', 'services_marketplace')");
  await c?.end();
});

let n = 0;
const svc = <T = Record<string, unknown>>(sql: string, args: unknown[] = []) =>
  asService(c, () => c.query(sql, args)).then((r) => r.rows as T[]);

/** A second attempt attached to an already-paid booking (the guest paid twice through two invoices). */
async function secondAttempt(bookingId: string, amount: number) {
  const gid = `inv_fix_${Date.now()}_${n++}`;
  const [p] = await svc<{ id: string }>(
    "insert into public.payments (gateway, gateway_payment_id, purpose, booking_id, property_id, amount) " +
    "select 'moyasar', $2, 'booking', id, property_id, $3 from public.bookings where id = $1 returning id", [bookingId, gid, amount]);
  const [{ r }] = await svc<{ r: string }>("select public.confirm_payment($1, $2, $3, $4, 'SAR', 0, $5) r",
    [p.id, gid, "paid", amount, JSON.stringify({ card_payment_id: `pay_${gid}` })]);
  return { id: p.id, result: r };
}

test("a second, late payment never shadows the payment that confirmed the booking", async () => {
  const b = await paidReadyBooking(c);
  const first = await payTarget(c, "booking", b.token, b.amount);
  expect(first.result).toBe("paid");
  const second = await secondAttempt(b.id, b.amount);
  expect(second.result).toBe("late_refund");
  const [{ id }] = await svc<{ id: string }>("select public.paid_payment_of('booking', $1) id", [b.id]);
  expect(id).toBe(first.payment);
  const [refund] = await svc<{ id: string }>("select id from public.refunds where payment_id = $1", [second.id]);
  await svc("select public.mark_refund($1, true, 'rf_x', $2, '{}')", [refund.id, b.amount]);
  const [bk] = await svc<{ payment_status: string; status: string }>("select status, payment_status from public.bookings where id = $1", [b.id]);
  expect(bk).toEqual({ status: "confirmed", payment_status: "paid" });
  const [{ v }] = await svc<{ v: { status: string; reference: string } }>("select public.payment_for_target($1) v", [b.token]);
  expect(v.status).toBe("paid");
  // The guest can still cancel against the real payment.
  const [{ v: preview }] = await svc<{ v: { paid: number } }>("select public.guest_cancel_booking($1, false) v", [b.token]);
  expect(Number(preview.paid)).toBe(b.amount);
});

test("a late payment is flagged, and the guest view says the hold had ended", async () => {
  const b = await paidReadyBooking(c);
  const p = await svc<{ payment_id: string }>("select payment_id from public.open_payment('booking', $1)", [b.token]);
  const gid = `inv_fix_${Date.now()}_${n++}`;
  await svc("select public.attach_gateway_payment($1, $2, false)", [p[0].payment_id, gid]);
  await c.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [b.id]);
  await svc("select public.expire_stale_bookings()");
  const [{ r }] = await svc<{ r: string }>("select public.confirm_payment($1, $2, 'paid', $3, 'SAR', 0, '{}') r", [p[0].payment_id, gid, b.amount]);
  expect(r).toBe("late_refund");
  const [{ v }] = await svc<{ v: { late: boolean } }>("select public.payment_for_target($1) v", [b.token]);
  expect(v.late).toBe(true);
});

test("owners cannot change a paid booking's status directly; the decision RPC is the only way", async () => {
  const b = await paidReadyBooking(c, { mode: "request" });
  await payTarget(c, "booking", b.token, b.amount);
  await expectError(as(c, b.owner, () => c.query("update public.bookings set status = 'rejected' where id = $1", [b.id])), "PAID_BOOKING_USE_RPC");
  await as(c, b.owner, () => c.query("select public.owner_decide_booking($1, 'reject', null)", [b.id]));
  const rf = await svc("select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.booking_id = $1", [b.id]);
  expect(rf).toHaveLength(1);
});

test("a mismatched gateway answer is kept on the payment and flagged, without advancing", async () => {
  const b = await paidReadyBooking(c);
  const [p] = await svc<{ payment_id: string }>("select payment_id from public.open_payment('booking', $1)", [b.token]);
  const gid = `inv_fix_${Date.now()}_${n++}`;
  await svc("select public.attach_gateway_payment($1, $2, false)", [p.payment_id, gid]);
  const [{ r }] = await svc<{ r: string }>("select public.confirm_payment($1, $2, 'paid', $3, 'SAR', 0, $4) r",
    [p.payment_id, gid, b.amount - 1, JSON.stringify({ seen: true })]);
  expect(r).toBe("mismatch");
  const [py] = await svc<{ status: string; gateway_note: string; raw: { seen: boolean } }>(
    "select status, gateway_note, raw from public.payments where id = $1", [p.payment_id]);
  expect(py).toMatchObject({ status: "initiated", gateway_note: "AMOUNT_MISMATCH", raw: { seen: true } });
  const [bk] = await svc<{ status: string }>("select status from public.bookings where id = $1", [b.id]);
  expect(bk.status).toBe("pending_payment");
});

test("a paid card payment inside a dead invoice is recorded and refunded, not used to confirm", async () => {
  const b = await paidReadyBooking(c);
  const [p] = await svc<{ payment_id: string }>("select payment_id from public.open_payment('booking', $1)", [b.token]);
  const gid = `inv_fix_${Date.now()}_${n++}`;
  await svc("select public.attach_gateway_payment($1, $2, false)", [p.payment_id, gid]);
  const [{ r }] = await svc<{ r: string }>("select public.confirm_payment($1, $2, 'paid_dead_invoice', $3, 'SAR', 0, '{}') r", [p.payment_id, gid, b.amount]);
  expect(r).toBe("late_refund");
  const [bk] = await svc<{ status: string }>("select status from public.bookings where id = $1", [b.id]);
  expect(bk.status).toBe("pending_payment");
  const rf = await svc<{ reason: string }>("select reason from public.refunds where payment_id = $1", [p.payment_id]);
  expect(rf).toEqual([{ reason: "late_payment" }]);
});

test("open_payment returns the hold's end so the invoice expires with it", async () => {
  const b = await paidReadyBooking(c);
  const [p] = await svc<{ expires_at: Date }>("select expires_at from public.open_payment('booking', $1)", [b.token]);
  const [bk] = await svc<{ hold_expires_at: Date }>("select hold_expires_at from public.bookings where id = $1", [b.id]);
  expect(new Date(p.expires_at).getTime()).toBe(new Date(bk.hold_expires_at).getTime());
});
