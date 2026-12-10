import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, db, expectDenied, expectError } from "./helpers";
import { bankTransferBooking, paidReadyBooking, payTarget } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key in ('stay_bookings', 'online_payments', 'services_marketplace')");
  await c?.end();
});

const svc = <T = Record<string, unknown>>(sql: string, args: unknown[] = []) =>
  asService(c, async () => (await c.query(sql, args)).rows as T[]);
const booking = async (id: string) => (await c.query("select * from public.bookings where id = $1", [id])).rows[0];
const payment = async (id: string) => (await c.query("select * from public.payments where id = $1", [id])).rows[0];
const notes = async (type: string, who: { user?: string; phone?: string }) =>
  (await c.query("select * from public.notifications where type = $1 and (user_id = $2 or phone = $3)",
    [type, who.user ?? null, who.phone ?? null])).rows;
const upload = async (token: string, path = `p/${Date.now()}.pdf`) =>
  (await svc<{ r: { result: string } }>("select public.submit_transfer_receipt($1, $2) r", [token, path]))[0].r.result;
const windows = () => svc("select public.process_transfer_windows()");

test("open_bank_transfer holds the dates for 10 minutes and reuses its payment", async () => {
  const b = await paidReadyBooking(c);
  const [first] = await svc<{ payment_id: string; amount: string; reference: string; expires_at: Date }>(
    "select * from public.open_bank_transfer($1)", [b.token]);
  const bk = await booking(b.id);
  expect(new Date(first.expires_at).getTime() - new Date(bk.created_at).getTime()).toBe(10 * 60e3);
  expect(new Date(bk.hold_expires_at).getTime()).toBe(new Date(first.expires_at).getTime());
  expect(Number(first.amount)).toBe(b.amount);
  expect(first.reference).toBe(b.reference);
  const [second] = await svc<{ payment_id: string }>("select * from public.open_bank_transfer($1)", [b.token]);
  expect(second.payment_id).toBe(first.payment_id);
  expect(await payment(first.payment_id)).toMatchObject({ gateway: "bank_transfer", status: "initiated" });
});

test("open_bank_transfer is service-role only", async () => {
  const b = await paidReadyBooking(c);
  await expectDenied(as(c, null, () => c.query("select * from public.open_bank_transfer($1)", [b.token])));
  await expectDenied(as(c, b.owner, () => c.query("select * from public.open_bank_transfer($1)", [b.token])));
  await expectDenied(as(c, null, () => c.query("select public.submit_transfer_receipt($1, 'x')", [b.token])));
  await expectDenied(as(c, null, () => c.query("select public.process_transfer_windows()")));
});

test("receipt moves the booking to the owner window and notifies both", async () => {
  const b = await bankTransferBooking(c);
  expect(await upload(b.token)).toBe("received");
  const bk = await booking(b.id);
  expect(bk).toMatchObject({ status: "pending_approval", payment_status: "receipt_review", hold_expires_at: null });
  expect(Math.abs(new Date(bk.owner_respond_by).getTime() - Date.now() - 25 * 60e3)).toBeLessThan(5000);
  expect((await payment(b.payment)).status).toBe("receipt_review");
  const owner = await notes("booking_transfer_received", { user: b.owner });
  expect(owner).toHaveLength(1);
  expect(owner[0].payload).toMatchObject({ guest_name: "سارة أحمد", guest_phone: b.phone, total: b.amount, reference: b.reference });
  expect(owner[0].payload.check_in).toBeTruthy();
  expect(await notes("booking_received", { phone: b.phone })).toHaveLength(1);
});

test("second upload replaces the receipt without a second notification", async () => {
  const b = await bankTransferBooking(c);
  await upload(b.token, "p/1.pdf");
  expect(await upload(b.token, "p/2.pdf")).toBe("replaced");
  const rows = (await c.query("select file_path, superseded from public.transfer_receipts where payment_id = $1 order by created_at, file_path",
    [b.payment])).rows;
  expect(rows).toEqual([{ file_path: "p/1.pdf", superseded: true }, { file_path: "p/2.pdf", superseded: false }]);
  expect(await notes("booking_transfer_received", { user: b.owner })).toHaveLength(1);
});

test("upload after the hold passed is a late receipt and does not revive the booking", async () => {
  const b = await bankTransferBooking(c);
  await c.query("update public.bookings set hold_expires_at = now() - interval '5 seconds' where id = $1", [b.id]);
  expect(await upload(b.token)).toBe("late");
  expect((await booking(b.id)).status).toBe("expired");
  expect(await payment(b.payment)).toMatchObject({ status: "receipt_review", late: true });
  expect(await notes("booking_transfer_received", { user: b.owner })).toHaveLength(0);

  const old = await bankTransferBooking(c);
  await c.query("update public.bookings set hold_expires_at = now() - interval '25 hours' where id = $1", [old.id]);
  await expectError(upload(old.token), "NOT_ACCEPTING_RECEIPTS");
});

test("owner is reminded at 15 minutes and the booking confirms itself at 25", async () => {
  const b = await bankTransferBooking(c, { mode: "request" });
  await upload(b.token);
  await c.query("update public.bookings set owner_respond_by = now() + interval '9 minutes' where id = $1", [b.id]);
  await windows();
  await windows();
  expect(await notes("booking_owner_reminder", { user: b.owner })).toHaveLength(1);
  expect((await booking(b.id)).status).toBe("pending_approval");
  await c.query("update public.bookings set owner_respond_by = now() - interval '1 second' where id = $1", [b.id]);
  await windows();
  expect((await booking(b.id)).status).toBe("confirmed");
  expect(await notes("booking_confirmed", { phone: b.phone })).toHaveLength(1);
  expect(await notes("booking_auto_confirmed", { user: b.owner })).toHaveLength(1);
  await windows();
  expect(await notes("booking_confirmed", { phone: b.phone })).toHaveLength(1);
});

test("cash and Moyasar bookings are untouched by the window job", async () => {
  const b = await paidReadyBooking(c, { mode: "request" });
  await payTarget(c, "booking", b.token, b.amount);
  await windows();
  expect((await booking(b.id)).status).toBe("pending_approval");
});

test("jolt-transfer-windows cron job exists", async () => {
  const hasCron = (await c.query("select to_regclass('cron.job') t")).rows[0].t;
  if (!hasCron) return;
  const { rows } = await c.query("select schedule, command from cron.job where jobname = 'jolt-transfer-windows'");
  expect(rows[0]).toMatchObject({ schedule: "* * * * *" });
});

test("final review: a booking whose receipt was rejected is never auto-confirmed", async () => {
  const b = await bankTransferBooking(c);
  await upload(b.token);
  await c.query("update public.payments set status = 'failed' where id = $1", [b.payment]);
  await c.query("update public.bookings set owner_respond_by = now() - interval '1 second' where id = $1", [b.id]);
  await windows();
  expect((await booking(b.id)).status).toBe("pending_approval");
  expect(await notes("booking_confirmed", { phone: b.phone })).toHaveLength(0);
});
