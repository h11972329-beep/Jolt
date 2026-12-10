import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, DATABASE_URL, expectDenied, expectError } from "./helpers";
import { completeProperty, guestPhone } from "./fixtures";

let c: pg.Client;
beforeAll(async () => {
  c = await db();
  // Earlier runs within the hour count toward the overall hourly cap on email codes.
  await c.query("update public.otp_verifications set created_at = created_at - interval '2 hours' where email is not null or ip is not null");
});
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key = 'stay_bookings'");
  await c?.end();
});

let seq = Date.now() % 1000000;
const email = () => `guest${seq++}@example.com`;
const anon = <T>(fn: () => Promise<T>) => as(c, null, fn);
let ipSeq = 1;
const ip = () => `10.0.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;
const requestEmailOtp = async (mail: string, phone: string, from = ip()): Promise<string> =>
  (await asService(c, () => c.query("select public.request_email_otp($1, $2, $3) id", [mail, phone, from]))).rows[0].id;
const svc = <T>(fn: () => Promise<T>) => asService(c, fn);
const codeOf = async (id: string): Promise<string> => (await c.query("select payload->>'code' code from public.notifications where id = $1", [id])).rows[0].code;

test("email OTP: queued as an email to the guest, validated, rate limited per email and per phone", async () => {
  const mail = email(), phone = guestPhone();
  const id = await requestEmailOtp(mail.toUpperCase(), phone);
  const n = (await c.query("select channel, email, phone, type, status from public.notifications where id = $1", [id])).rows[0];
  expect(n).toMatchObject({ channel: "email", email: mail, phone: null, type: "otp", status: "queued" });
  expect(await codeOf(id)).toMatch(/^\d{6}$/);
  await expectError(svc(() => c.query("select public.request_email_otp('not-an-email', $1, $2)", [guestPhone(), ip()])), "EMAIL_INVALID");
  await expectError(svc(() => c.query("select public.request_email_otp($1, '12345', $2)", [email(), ip()])), "PHONE_INVALID");
  await requestEmailOtp(mail, guestPhone()); await requestEmailOtp(mail, guestPhone());
  await expectError(svc(() => c.query("select public.request_email_otp($1, $2, $3)", [mail, guestPhone(), ip()])), "OTP_RATE_LIMIT");
  const p2 = guestPhone();
  await requestEmailOtp(email(), p2); await requestEmailOtp(email(), p2); await requestEmailOtp(email(), p2);
  await expectError(svc(() => c.query("select public.request_email_otp($1, $2, $3)", [email(), p2, ip()])), "OTP_RATE_LIMIT");
});

test("only the server asks for email codes, and one address (IP) cannot ask for more than 10 an hour", async () => {
  await expectDenied(anon(() => c.query("select public.request_email_otp($1, $2, '1.2.3.4')", [email(), guestPhone()])));
  await expectDenied(as(c, await createUser(c, { role: "owner" }), () => c.query("select public.request_email_otp($1, $2, '1.2.3.4')", [email(), guestPhone()])));
  const from = "203.0.113.7";
  for (let i = 0; i < 10; i++) await requestEmailOtp(email(), guestPhone(), from);
  await expectError(svc(() => c.query("select public.request_email_otp($1, $2, $3)", [email(), guestPhone(), from])), "OTP_RATE_LIMIT");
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
  const token = rows[0].tracking_token;
  const g = (await c.query("select g.email from public.booking_guests g join public.bookings b on b.id = g.booking_id where b.tracking_token = $1",
    [token])).rows[0];
  expect(g.email).toBe(mail);
  const to = async (payload: object) => (await svc(() => c.query("select public.guest_email_for_message($1, $2) e", [phone, JSON.stringify(payload)]))).rows[0].e;
  expect(await to({ reference: "x", token })).toBe(mail);
  expect(await to({ subject: "شكوى" })).toBe(mail);
  // Someone else asks for a code for this phone with their own address and never uses it:
  // the guest's booking updates, and their other messages, still go to the address they proved.
  await requestEmailOtp("attacker@example.com", phone);
  expect(await to({ reference: "x", token })).toBe(mail);
  expect(await to({ subject: "شكوى" })).toBe(mail);
  expect(await to({ token: "no-such-token" })).toBe(mail);
  expect(await svc(() => c.query("select public.guest_email_for_message('0559999999', '{}') e")).then((r) => r.rows[0].e)).toBeNull();
  await expectDenied(anon(() => c.query("select public.guest_email_for_message($1, '{}')", [phone])));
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
  // A failure is retried (up to 3 attempts), then stays failed; a claim that keeps dying stops being requeued.
  await asService(c, () => c.query("select public.finish_notification($1, 'failed', 'email provider 503')", [mine[2].id]));
  expect((await c.query("select status, error from public.notifications where id = $1", [mine[2].id])).rows[0]).toEqual({ status: "queued", error: "email provider 503" });
  await c.query("update public.notifications set status = 'sending', attempts = 3 where id = $1", [mine[2].id]);
  await asService(c, () => c.query("select public.finish_notification($1, 'failed', 'email provider 503')", [mine[2].id]));
  expect((await c.query("select status from public.notifications where id = $1", [mine[2].id])).rows[0].status).toBe("failed");
  await c.query("update public.notifications set status = 'sending', attempts = 3, claimed_at = now() - interval '11 minutes' where id = $1", [mine[3].id]);
  expect((await asService(c, () => c.query("select id from public.claim_notifications(500)"))).rows.map((r) => r.id)).not.toContain(mine[3].id);
  expect((await c.query("select status from public.notifications where id = $1", [mine[3].id])).rows[0].status).toBe("failed");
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
  // The same browser, now signed in as v: the endpoint moves to v.
  await as(c, v, () => c.query("select public.save_push_subscription($1, 'k2', 'a2')", [`https://push.example/${u}`]));
  expect((await as(c, u, () => c.query("select * from public.push_subscriptions"))).rowCount).toBe(0);
  expect((await as(c, v, () => c.query("select p256dh from public.push_subscriptions"))).rows).toEqual([{ p256dh: "k2" }]);
  await expectDenied(anon(() => c.query("select public.save_push_subscription('https://push.example/z', 'k', 'a')")));
});

test("past 100 email codes in an hour across everyone, further requests wait (protects the sending quota)", async () => {
  await c.query(`insert into public.otp_verifications (phone, email, code_hash, purpose, expires_at)
    select '0550000000', 'bulk' || g || '@example.com', 'x', 'booking', now() + interval '10 minutes' from generate_series(1, 100) g`);
  try {
    await expectError(svc(() => c.query("select public.request_email_otp($1, $2, $3)", [email(), guestPhone(), ip()])), "OTP_RATE_LIMIT");
  } finally {
    await c.query("delete from public.otp_verifications where email like 'bulk%@example.com'");
  }
});
