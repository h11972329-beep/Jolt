import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectError, makeAdmin } from "./helpers";
import { bankTransferBooking, paidReadyBooking } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
});
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key in ('stay_bookings', 'online_payments', 'services_marketplace')");
  await c?.end();
});

const svc = <T = Record<string, unknown>>(sql: string, args: unknown[] = []) =>
  asService(c, async () => (await c.query(sql, args)).rows as T[]);
const booking = async (id: string) => (await c.query("select * from public.bookings where id = $1", [id])).rows[0];
const payment = async (id: string) => (await c.query("select * from public.payments where id = $1", [id])).rows[0];
const refunds = async (pid: string) =>
  (await c.query("select id, amount::int, status, reason, customer_iban, customer_name from public.refunds where payment_id = $1 order by created_at", [pid])).rows;
const ledger = async (pid: string) =>
  (await c.query("select account, amount::int from public.ledger_entries where ref_id = $1 order by id", [pid])).rows as { account: string; amount: number }[];
const notes = async (type: string, who: { user?: string; phone?: string }) =>
  (await c.query("select * from public.notifications where type = $1 and (user_id = $2 or phone = $3)",
    [type, who.user ?? null, who.phone ?? null])).rows;
const decide = (owner: string, id: string, decision: string, note: string | null) =>
  as(c, owner, () => c.query("select public.owner_decide_booking($1, $2, $3)", [id, decision, note]));
const confirm = async (pid: string, received: number, ref: string | null = null) =>
  (await as(c, admin, () => c.query("select public.admin_confirm_transfer($1, $2, $3) r", [pid, received, ref]))).rows[0].r as string;
const reject = (pid: string, reason: string) =>
  as(c, admin, () => c.query("select public.admin_reject_transfer($1, $2)", [pid, reason]));
const stayIn = (id: string, days: number) => c.query(
  `update public.bookings set stay = tstzrange(((public.riyadh_today() + $2::int) + time '16:00') at time zone 'Asia/Riyadh',
                                               ((public.riyadh_today() + $2::int + 2) + time '12:00') at time zone 'Asia/Riyadh', '[)')
   where id = $1`, [id, days]);
const pastStay = (id: string) =>
  c.query("update public.bookings set stay = tstzrange(now() - interval '2 days', now() - interval '1 hour', '[)') where id = $1", [id]);

/** A bank-transfer booking whose receipt was uploaded: in the owner's window. */
async function inWindow(mode: "instant" | "request" = "instant") {
  const b = await bankTransferBooking(c, { mode });
  await svc("select public.submit_transfer_receipt($1, 'r/x.pdf')", [b.token]);
  return b;
}
/** …and confirmed (the owner's window ended). */
async function confirmedInReview() {
  const b = await inWindow();
  await c.query("update public.bookings set owner_respond_by = now() - interval '1 second' where id = $1", [b.id]);
  await svc("select public.process_transfer_windows()");
  return b;
}

test("owner must give a reason to reject or cancel a bank-transfer booking", async () => {
  const b = await inWindow();
  await expectError(decide(b.owner, b.id, "reject", "  "), "REASON_REQUIRED");
  await decide(b.owner, b.id, "reject", "الشاليه تحت الصيانة");
  const bk = await booking(b.id);
  expect(bk).toMatchObject({ status: "rejected", owner_note: "الشاليه تحت الصيانة" });
  const [n] = await notes("booking_rejected", { phone: b.phone });
  expect(n.payload.reason).toBe("الشاليه تحت الصيانة");
  expect(await refunds(b.payment)).toHaveLength(0);
});

test("owner cannot cancel within 2 hours of check-in", async () => {
  const b = await confirmedInReview();
  await c.query("update public.bookings set stay = tstzrange(now() + interval '1 hour', now() + interval '2 days', '[)') where id = $1", [b.id]);
  await expectError(decide(b.owner, b.id, "cancel", "ظرف طارئ"), "TOO_LATE_TO_CANCEL");
  await c.query("update public.bookings set stay = tstzrange(now() + interval '3 hours', now() + interval '2 days', '[)') where id = $1", [b.id]);
  await decide(b.owner, b.id, "cancel", "ظرف طارئ");
  expect((await booking(b.id)).status).toBe("cancelled");
});

test("cash bookings keep today's owner rules", async () => {
  await c.query("update public.feature_flags set enabled = true where key = 'stay_bookings'");
  const b = await paidReadyBooking(c, { mode: "request" });
  await c.query("update public.bookings set status = 'pending_approval', hold_expires_at = now() + interval '1 day' where id = $1", [b.id]);
  await decide(b.owner, b.id, "reject", null);
  expect((await booking(b.id)).status).toBe("rejected");
});

test("owner decision after auto-confirm is BAD_TRANSITION, one guest message", async () => {
  const b = await confirmedInReview();
  await expectError(decide(b.owner, b.id, "confirm", null), "BAD_TRANSITION");
  expect(await notes("booking_confirmed", { phone: b.phone })).toHaveLength(1);
});

test("admin confirm, equal amount: paid, ledger in, owner earns at completion", async () => {
  const b = await confirmedInReview();
  const trx = `TRX-${Date.now()}`;
  expect(await confirm(b.payment, b.amount, trx)).toBe("paid");
  expect(await payment(b.payment)).toMatchObject({ status: "paid", gateway_payment_id: trx, verified_by: admin });
  expect((await booking(b.id)).payment_status).toBe("paid");
  const l = await ledger(b.payment);
  expect(l.reduce((s, x) => s + x.amount, 0)).toBe(0);
  expect(l).toContainEqual({ account: "guest_funds", amount: b.amount });
  const rec = (await c.query("select match_status, reviewed_by from public.transfer_receipts where payment_id = $1 and not superseded", [b.payment])).rows[0];
  expect(rec).toEqual({ match_status: "matched", reviewed_by: admin });
  await pastStay(b.id);
  await svc("select public.complete_finished_stays()");
  expect((await ledger(b.payment)).some((x) => x.account === `owner:${b.owner}`)).toBe(true);
});

test("before admin confirm, a completed stay earns nothing; confirm after completion earns at once", async () => {
  const b = await confirmedInReview();
  await pastStay(b.id);
  await svc("select public.complete_finished_stays()");
  expect((await booking(b.id)).status).toBe("completed");
  expect(await ledger(b.payment)).toHaveLength(0);
  expect(await confirm(b.payment, b.amount)).toBe("paid");
  expect((await ledger(b.payment)).some((x) => x.account === `owner:${b.owner}`)).toBe(true);
});

test("confirming twice posts the ledger once", async () => {
  const b = await confirmedInReview();
  await confirm(b.payment, b.amount);
  const n = (await ledger(b.payment)).length;
  await expectError(confirm(b.payment, b.amount), "NOT_IN_REVIEW");
  expect(await ledger(b.payment)).toHaveLength(n);
  await expectError(confirm((await inWindow()).payment, 0), "AMOUNT_INVALID");
});

test("overpaid: excess refunded manually", async () => {
  const b = await confirmedInReview();
  expect(await confirm(b.payment, b.amount + 5000)).toBe("paid");
  expect(await refunds(b.payment)).toMatchObject([{ amount: 5000, reason: "overpaid", status: "pending" }]);
  expect((await booking(b.id)).status).toBe("confirmed");
});

test("underpaid: booking cancelled and everything received refunded", async () => {
  const b = await confirmedInReview();
  expect(await confirm(b.payment, b.amount - 10000)).toBe("underpaid");
  expect((await booking(b.id)).status).toBe("cancelled");
  expect(await refunds(b.payment)).toMatchObject([{ amount: b.amount - 10000, reason: "underpaid" }]);
  const [n] = await notes("booking_cancelled", { phone: b.phone });
  expect(n.payload.reason).toBe("underpaid");
  expect(await notes("booking_cancelled_underpaid", { user: b.owner })).toHaveLength(1);
});

test("owner-rejected booking: confirm refunds in full", async () => {
  const b = await inWindow();
  await decide(b.owner, b.id, "reject", "غير متاح");
  expect(await confirm(b.payment, b.amount)).toBe("refunded");
  expect(await refunds(b.payment)).toMatchObject([{ amount: b.amount, reason: "owner_rejected" }]);
});

test("late receipt: confirm refunds in full and the booking stays expired", async () => {
  const b = await bankTransferBooking(c);
  await c.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [b.id]);
  await svc("select public.submit_transfer_receipt($1, 'r/late.pdf')", [b.token]);
  expect(await confirm(b.payment, b.amount)).toBe("refunded");
  expect(await refunds(b.payment)).toMatchObject([{ amount: b.amount, reason: "late_payment" }]);
  expect((await booking(b.id)).status).toBe("expired");
});

test("guest cancelled during review: refund % and owner share wait for the admin", async () => {
  const b = await confirmedInReview();
  await c.query("update public.bookings set cancellation_policy_snapshot = $2 where id = $1",
    [b.id, JSON.stringify([{ days_before: 7, refund_pct: 100 }, { days_before: 3, refund_pct: 50 }, { days_before: 0, refund_pct: 0 }])]);
  await stayIn(b.id, 5);
  const [{ v: preview }] = await svc<{ v: { pct: number; refund: number } }>("select public.guest_cancel_booking($1, false) v", [b.token]);
  expect(preview).toMatchObject({ pct: 50, refund: b.amount / 2 });
  await svc("select public.guest_cancel_booking($1, true)", [b.token]);
  expect(await booking(b.id)).toMatchObject({ status: "cancelled", cancel_refund_pct: 50 });
  expect(await refunds(b.payment)).toHaveLength(0);
  expect(await ledger(b.payment)).toHaveLength(0);
  expect(await confirm(b.payment, b.amount)).toBe("guest_cancelled");
  expect(await refunds(b.payment)).toMatchObject([{ amount: b.amount / 2, reason: "guest_cancelled" }]);
  expect((await ledger(b.payment)).some((x) => x.account === `owner:${b.owner}`)).toBe(true);
});

test("reject: payment failed, booking cancelled before check-in, no ledger, no refund", async () => {
  const b = await confirmedInReview();
  await reject(b.payment, "لم يصل التحويل");
  expect(await payment(b.payment)).toMatchObject({ status: "failed", gateway_note: "لم يصل التحويل" });
  expect((await booking(b.id)).status).toBe("cancelled");
  expect(await ledger(b.payment)).toHaveLength(0);
  expect(await refunds(b.payment)).toHaveLength(0);
  const [n] = await notes("booking_payment_rejected", { phone: b.phone });
  expect(n.payload.reason).toBe("لم يصل التحويل");
  expect(await notes("booking_payment_rejected", { user: b.owner })).toHaveLength(1);
  await expectError(reject(b.payment, "مرة أخرى"), "NOT_IN_REVIEW");
});

test("reject after check-in leaves the booking as it is", async () => {
  const b = await confirmedInReview();
  await c.query("update public.bookings set stay = tstzrange(now() - interval '1 hour', now() + interval '1 day', '[)') where id = $1", [b.id]);
  await reject(b.payment, "لم يصل التحويل");
  expect((await booking(b.id)).status).toBe("confirmed");
});

test("manual refund of a bank-transfer payment is marked sent with a reference", async () => {
  const b = await confirmedInReview();
  await confirm(b.payment, b.amount + 3000);
  const [r] = await refunds(b.payment);
  await expectError(as(c, admin, () => c.query("select public.admin_mark_manual_refund($1, 'BANK-9')", [r.id])), "IBAN_REQUIRED");
  await as(c, null, () => c.query("select public.guest_set_refund_iban($1, $2, 'سارة أحمد')", [b.token, "SA0380000000608010167519"]));
  await as(c, admin, () => c.query("select public.admin_mark_manual_refund($1, 'BANK-9')", [r.id]));
  expect((await refunds(b.payment))[0]).toMatchObject({ status: "sent" });
});

test("guest_set_refund_iban stores the IBAN on the booking's due refunds; wrong token or nothing due raises", async () => {
  const b = await inWindow();
  await expectError(as(c, null, () => c.query("select public.guest_set_refund_iban($1, $2, 'سارة')", [b.token, "SA0380000000608010167519"])), "NO_REFUND_DUE");
  await decide(b.owner, b.id, "reject", "غير متاح");
  await confirm(b.payment, b.amount);
  await expectError(as(c, null, () => c.query("select public.guest_set_refund_iban($1, $2, 'سارة')", ["f".repeat(48), "SA0380000000608010167519"])), "NO_REFUND_DUE");
  await expectError(as(c, null, () => c.query("select public.guest_set_refund_iban($1, $2, 'سارة')", [b.token, "SA03"])), "IBAN_INVALID");
  const { rows } = await as(c, null, () => c.query("select public.guest_set_refund_iban($1, $2, 'سارة أحمد') n", [b.token, "SA0380000000608010167519"]));
  expect(rows[0].n).toBe(1);
  expect((await refunds(b.payment))[0]).toMatchObject({ customer_iban: "SA0380000000608010167519", customer_name: "سارة أحمد" });
});

test("booking_by_token reports owner_respond_by, refund_iban_needed and the owner's reason", async () => {
  const b = await inWindow();
  const view = async () => (await as(c, null, () => c.query("select public.booking_by_token($1) v", [b.token]))).rows[0].v;
  let v = await view();
  expect(v.owner_respond_by).toBeTruthy();
  expect(v).toMatchObject({ payment_gateway: "bank_transfer", transfer_late: false, refund_iban_needed: false });
  await decide(b.owner, b.id, "reject", "غير متاح");
  await confirm(b.payment, b.amount);
  v = await view();
  expect(v).toMatchObject({ owner_note: "غير متاح", refund_iban_needed: true });
});

test("admin RPCs refuse non-admins", async () => {
  const b = await confirmedInReview();
  await expectError(as(c, b.owner, () => c.query("select public.admin_confirm_transfer($1, $2, null)", [b.payment, b.amount])), "NOT_ALLOWED");
  await expectError(as(c, b.owner, () => c.query("select public.admin_reject_transfer($1, 'x')", [b.payment])), "NOT_ALLOWED");
});

test("final review: after the 25 minutes the owner cannot reject, even before the cron runs", async () => {
  const b = await inWindow();
  await c.query("update public.bookings set owner_respond_by = now() - interval '30 seconds' where id = $1", [b.id]);
  await expectError(decide(b.owner, b.id, "reject", "متأخر"), "BAD_TRANSITION");
  // The refused call rolls back with its transaction; the next window run (cron or page load) confirms it once.
  await svc("select public.process_transfer_windows()");
  expect((await booking(b.id)).status).toBe("confirmed");
  expect(await notes("booking_confirmed", { phone: b.phone })).toHaveLength(1);
});

test("final review: the guest can cancel right after the 25 minutes, before the cron runs", async () => {
  const b = await inWindow();
  await c.query("update public.bookings set owner_respond_by = now() - interval '30 seconds' where id = $1", [b.id]);
  await svc("select public.guest_cancel_booking($1, false)", [b.token]);
});

test("final review: a refund that needs the guest's IBAN tells the guest once", async () => {
  const b = await inWindow();
  await decide(b.owner, b.id, "reject", "غير متاح");
  await confirm(b.payment, b.amount + 1000);
  const n = await notes("refund_iban_needed", { phone: b.phone });
  expect(n).toHaveLength(1);
  expect(n[0].payload).toMatchObject({ reference: b.reference, token: b.token });
  const paid = await confirmedInReview();
  await confirm(paid.payment, paid.amount);
  expect(await notes("refund_iban_needed", { phone: paid.phone })).toHaveLength(0);
});

test("final review: rejecting a receipt on a booking still awaiting the owner cancels it even after check-in", async () => {
  const b = await inWindow();
  await c.query("update public.bookings set stay = tstzrange(now() - interval '1 hour', now() + interval '1 day', '[)') where id = $1", [b.id]);
  await reject(b.payment, "لم يصل التحويل");
  expect((await booking(b.id)).status).toBe("cancelled");
});
