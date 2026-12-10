import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, DATABASE_URL, expectDenied, expectError } from "./helpers";
import { completeProperty, guestPhone } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key = 'stay_bookings'");
  await c?.end();
});

let seq = Date.now() % 1000000;
const email = () => `guest${seq++}@example.com`;
const anon = <T>(fn: () => Promise<T>) => as(c, null, fn);
const requestEmailOtp = async (mail: string, phone: string): Promise<string> =>
  (await anon(() => c.query("select public.request_email_otp($1, $2) id", [mail, phone]))).rows[0].id;
const codeOf = async (id: string): Promise<string> => (await c.query("select payload->>'code' code from public.notifications where id = $1", [id])).rows[0].code;

test("email OTP: queued as an email to the guest, validated, rate limited per email and per phone", async () => {
  const mail = email(), phone = guestPhone();
  const id = await requestEmailOtp(mail.toUpperCase(), phone);
  const n = (await c.query("select channel, email, phone, type, status from public.notifications where id = $1", [id])).rows[0];
  expect(n).toMatchObject({ channel: "email", email: mail, phone: null, type: "otp", status: "queued" });
  expect(await codeOf(id)).toMatch(/^\d{6}$/);
  await expectError(anon(() => c.query("select public.request_email_otp('not-an-email', $1)", [guestPhone()])), "EMAIL_INVALID");
  await expectError(anon(() => c.query("select public.request_email_otp($1, '12345')", [email()])), "PHONE_INVALID");
  await requestEmailOtp(mail, guestPhone()); await requestEmailOtp(mail, guestPhone());
  await expectError(anon(() => c.query("select public.request_email_otp($1, $2)", [mail, guestPhone()])), "OTP_RATE_LIMIT");
  const p2 = guestPhone();
  await requestEmailOtp(email(), p2); await requestEmailOtp(email(), p2); await requestEmailOtp(email(), p2);
  await expectError(anon(() => c.query("select public.request_email_otp($1, $2)", [email(), p2])), "OTP_RATE_LIMIT");
});

test("a booking made with an email code records the guest's email", async () => {
  const owner = await createUser(c, { role: "owner" });
  const prop = await completeProperty(c, owner);
  await c.query("update public.users set phone = '0555555555' where id = $1", [owner]);
  await c.query("update public.properties set status = 'active', bookings_enabled = true where id = $1", [prop]);
  await c.query("update public.feature_flags set enabled = true where key = 'stay_bookings'");
  const mail = email(), phone = guestPhone();
  const code = await codeOf(await requestEmailOtp(mail, phone));
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const { rows } = await anon(() => c.query("select * from public.create_booking_request($1, $2, $3, null, 'سارة', $4, $5, 2, null)",
    [prop, day(50), day(51), phone, code]));
  expect(rows[0].error).toBeNull();
  const g = (await c.query("select g.email from public.booking_guests g join public.bookings b on b.id = g.booking_id where b.tracking_token = $1",
    [rows[0].tracking_token])).rows[0];
  expect(g.email).toBe(mail);
  expect((await asService(c, () => c.query("select public.guest_email_for_phone($1) e", [phone]))).rows[0].e).toBe(mail);
});

test("two senders never claim the same row, and stale claims are requeued", async () => {
  // Other test files leave hundreds of queued rows; claims take the oldest first (500 at most), so set them aside.
  await c.query("update public.notifications set status = 'skipped' where status in ('queued', 'sending')");
  const u = await createUser(c, { role: "owner" });
  for (let i = 0; i < 4; i++) await c.query("insert into public.notifications (user_id, type, channel) values ($1, 'test_claim', 'in_app')", [u]);
  // A sender that died earlier left a claim behind: both senders see it as stale.
  await c.query("insert into public.notifications (user_id, type, channel, status, claimed_at) values ($1, 'test_claim', 'in_app', 'sending', now() - interval '11 minutes')", [u]);
  const other = new pg.Client({ connectionString: DATABASE_URL }); await other.connect();
  try {
    await c.query("begin"); await c.query("set local role service_role");
    const a = (await c.query("select id from public.claim_notifications(1000)")).rows.map((r) => r.id);
    await other.query("begin"); await other.query("set local role service_role"); await other.query("set local lock_timeout = '2s'");
    const b = (await other.query("select id from public.claim_notifications(1000)")).rows.map((r) => r.id);
    await other.query("commit"); await c.query("commit");
    expect(a.filter((x) => b.includes(x))).toEqual([]);
  } finally { await other.query("rollback").catch(() => {}); await c.query("rollback").catch(() => {}); await other.end(); }
  const mine = (await c.query("select id, status, attempts from public.notifications where user_id = $1", [u])).rows;
  expect(mine.every((r) => r.status === "sending" && r.attempts === 1)).toBe(true);
  await c.query("update public.notifications set claimed_at = now() - interval '11 minutes' where id = $1", [mine[0].id]);
  const again = (await asService(c, () => c.query("select id from public.claim_notifications(1000)"))).rows.map((r) => r.id);
  expect(again).toContain(mine[0].id);
  await asService(c, () => c.query("select public.finish_notification($1, 'skipped', 'لا يوجد مزود')", [mine[0].id]));
  expect((await c.query("select status, error from public.notifications where id = $1", [mine[0].id])).rows[0]).toEqual({ status: "skipped", error: "لا يوجد مزود" });
  await asService(c, () => c.query("select public.finish_notification($1, 'sent', null)", [mine[1].id]));
  expect((await c.query("select sent_at from public.notifications where id = $1", [mine[1].id])).rows[0].sent_at).not.toBeNull();
});

test("only the server may claim or finish; users mark only their own as read", async () => {
  const u = await createUser(c, { role: "owner" }), v = await createUser(c, { role: "owner" });
  await expectDenied(anon(() => c.query("select public.claim_notifications(1)")));
  await expectDenied(as(c, u, () => c.query("select public.claim_notifications(1)")));
  await expectDenied(as(c, u, () => c.query("select public.finish_notification(gen_random_uuid(), 'sent', null)")));
  await c.query("insert into public.notifications (user_id, type, channel) values ($1, 'x', 'in_app'), ($2, 'x', 'in_app')", [u, v]);
  await as(c, u, () => c.query("select public.mark_notifications_read()"));
  const r = (await c.query("select user_id, read_at is not null as read from public.notifications where user_id in ($1, $2)", [u, v])).rows;
  expect(r.find((x) => x.user_id === u)!.read).toBe(true);
  expect(r.find((x) => x.user_id === v)!.read).toBe(false);
});

test("push subscriptions belong to their user", async () => {
  const u = await createUser(c, { role: "owner" }), v = await createUser(c, { role: "owner" });
  await as(c, u, () => c.query("insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, 'k', 'a')", [u, `https://push.example/${u}`]));
  await expectDenied(as(c, v, () => c.query("insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/x', 'k', 'a')", [u])));
  expect((await as(c, v, () => c.query("select * from public.push_subscriptions"))).rowCount).toBe(0);
  expect((await as(c, u, () => c.query("select * from public.push_subscriptions"))).rowCount).toBe(1);
});
