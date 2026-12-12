import { afterAll, beforeAll, expect, test } from "vitest";
import type pg from "pg";
import { as, asService, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { activeTrial, completeProperty, expireSubscription } from "./fixtures";

let c: pg.Client;
let admin: string;

beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
});
afterAll(async () => {
  // Files share one database and run in turn: leave the flag at its default for platform.test.ts.
  await c.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  await c.end();
});

const sub = async (owner: string) =>
  (await c.query("select s.status::text, s.current_period_end, pl.key from public.subscriptions s join public.plans pl on pl.id = s.plan_id where s.user_id = $1", [owner])).rows;
const premium = async (owner: string) => (await c.query("select public.owner_is_premium_internal($1) as ok", [owner])).rows[0].ok as boolean;
const daysAway = (t: Date) => (t.getTime() - Date.now()) / 86_400_000;
const notes = async (owner: string, type: string) =>
  Number((await c.query("select count(*) from public.notifications where user_id = $1 and type = $2 and channel = 'in_app'", [owner, type])).rows[0].count);

async function approvedOwner(): Promise<{ owner: string; prop: string }> {
  const owner = await createUser(c, { role: "owner" });
  const prop = await completeProperty(c, owner);
  await c.query("update public.properties set status = 'pending_review' where id = $1", [prop]);
  await as(c, admin, () => c.query("select public.admin_review_property($1, 'approve', null)", [prop]));
  return { owner, prop };
}

async function inReview(owner: string, plan = "premium"): Promise<string> {
  const pay = (await as(c, owner, () => c.query("select * from public.open_subscription_transfer($1)", [plan]))).rows[0].payment_id as string;
  await as(c, owner, () => c.query("select public.submit_subscription_receipt($1, $2)", [pay, `sub/${owner}/${pay}.pdf`]));
  return pay;
}

test("approving the first chalet starts a 14-day premium trial", async () => {
  const { owner } = await approvedOwner();
  const rows = await sub(owner);
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe("trialing");
  expect(rows[0].key).toBe("premium");
  expect(daysAway(rows[0].current_period_end)).toBeGreaterThan(13.9);
  expect(daysAway(rows[0].current_period_end)).toBeLessThan(14.1);
  expect(await premium(owner)).toBe(true);
});

test("a second approved chalet does not touch the trial", async () => {
  const { owner } = await approvedOwner();
  await c.query("update public.subscriptions set current_period_end = now() + interval '5 days' where user_id = $1", [owner]);
  const before = (await sub(owner))[0].current_period_end.getTime();
  const p2 = await completeProperty(c, owner);
  await c.query("update public.properties set status = 'pending_review' where id = $1", [p2]);
  await as(c, admin, () => c.query("select public.admin_review_property($1, 'approve', null)", [p2]));
  const rows = await sub(owner);
  expect(rows).toHaveLength(1);
  expect(rows[0].current_period_end.getTime()).toBe(before);
});

test("trial over: services close, bookings unaffected", async () => {
  const { owner, prop } = await approvedOwner();
  await c.query("update public.properties set bookings_enabled = true where id = $1", [prop]);
  await c.query("update public.feature_flags set enabled = true where key = 'services_marketplace'");
  expect((await c.query("select public.services_open_at($1) as ok", [prop])).rows[0].ok).toBe(true);
  await expireSubscription(c, owner);
  expect(await premium(owner)).toBe(false);
  expect((await c.query("select public.services_open_at($1) as ok", [prop])).rows[0].ok).toBe(false);
  const p = (await c.query("select status::text, bookings_enabled from public.properties where id = $1", [prop])).rows[0];
  expect(p).toEqual({ status: "active", bookings_enabled: true });
});

test("owner opens a transfer and reuses it", async () => {
  const { owner } = await approvedOwner();
  const open = async () => (await as(c, owner, () => c.query("select * from public.open_subscription_transfer('premium')"))).rows[0];
  const a = await open();
  const b = await open();
  expect(b.payment_id).toBe(a.payment_id);
  expect(Number(a.amount)).toBe(20000);
  expect(a.reference).toMatch(/^SUB/);
});

test("unknown plan rejected", async () => {
  const { owner } = await approvedOwner();
  await expectError(as(c, owner, () => c.query("select * from public.open_subscription_transfer('gold')")), "PLAN_INVALID");
});

test("receipt path must be in the owner's folder, and the payment the owner's", async () => {
  const { owner } = await approvedOwner();
  const { owner: other } = await approvedOwner();
  const pay = (await as(c, owner, () => c.query("select * from public.open_subscription_transfer('premium')"))).rows[0].payment_id;
  await expectDenied(as(c, owner, () => c.query("select public.submit_subscription_receipt($1, $2)", [pay, `sub/${other}/${pay}.pdf`])));
  await expectDenied(as(c, other, () => c.query("select public.submit_subscription_receipt($1, $2)", [pay, `sub/${other}/${pay}.pdf`])));
});

test("opening a new transfer while a receipt is in review is refused", async () => {
  const { owner } = await approvedOwner();
  await inReview(owner);
  await expectError(as(c, owner, () => c.query("select * from public.open_subscription_transfer('basic')")), "IN_REVIEW");
});

test("confirm activates a month and issues an invoice", async () => {
  const { owner } = await approvedOwner();
  const trialEnd = (await sub(owner))[0].current_period_end as Date;
  const pay = await inReview(owner);
  expect((await as(c, owner, () => c.query("select public.my_subscription() as s"))).rows[0].s.pending.status).toBe("receipt_review");
  await as(c, admin, () => c.query("select public.admin_confirm_subscription($1)", [pay]));
  const rows = await sub(owner);
  expect(rows[0].status).toBe("active");
  const expected = new Date(trialEnd);
  expected.setMonth(expected.getMonth() + 1);
  expect(Math.abs(rows[0].current_period_end.getTime() - expected.getTime())).toBeLessThan(86_400_000 * 1.01);
  expect(rows[0].current_period_end.getTime()).toBeGreaterThan(trialEnd.getTime() + 27 * 86_400_000);
  const inv = (await c.query("select i.status from public.invoices i join public.subscriptions s on s.id = i.subscription_id where s.user_id = $1", [owner])).rows;
  expect(inv).toEqual([{ status: "paid" }]);
  expect(await notes(owner, "subscription_confirmed")).toBe(1);
  expect((await c.query("select status::text from public.payments where id = $1", [pay])).rows[0].status).toBe("paid");
});

test("second confirm fails and changes nothing", async () => {
  const { owner } = await approvedOwner();
  const pay = await inReview(owner);
  await as(c, admin, () => c.query("select public.admin_confirm_subscription($1)", [pay]));
  const end = (await sub(owner))[0].current_period_end.getTime();
  await expectError(as(c, admin, () => c.query("select public.admin_confirm_subscription($1)", [pay])), "NOT_IN_REVIEW");
  expect((await sub(owner))[0].current_period_end.getTime()).toBe(end);
});

test("confirming a basic payment drops premium", async () => {
  const { owner } = await approvedOwner();
  const pay = await inReview(owner, "basic");
  await as(c, admin, () => c.query("select public.admin_confirm_subscription($1)", [pay]));
  expect((await sub(owner))[0].key).toBe("basic");
  expect(await premium(owner)).toBe(false);
});

test("reject needs a reason and tells the owner", async () => {
  const { owner } = await approvedOwner();
  const pay = await inReview(owner);
  await expectError(as(c, admin, () => c.query("select public.admin_reject_subscription($1, '')", [pay])), "REASON_REQUIRED");
  await as(c, admin, () => c.query("select public.admin_reject_subscription($1, 'المبلغ ناقص')", [pay]));
  expect((await c.query("select status::text from public.payments where id = $1", [pay])).rows[0].status).toBe("failed");
  const s = (await as(c, owner, () => c.query("select public.my_subscription() as s"))).rows[0].s;
  expect(s.last_rejection).toBe("المبلغ ناقص");
  expect(s.pending).toBeNull();
  expect(await notes(owner, "subscription_rejected")).toBe(1);
});

test("non-admin cannot confirm or reject", async () => {
  const { owner } = await approvedOwner();
  const pay = await inReview(owner);
  await expectDenied(as(c, owner, () => c.query("select public.admin_confirm_subscription($1)", [pay])));
  await expectDenied(as(c, owner, () => c.query("select public.admin_reject_subscription($1, 'سبب ما')", [pay])));
});

test("my_subscription reports the trial and is null before approval", async () => {
  const fresh = await createUser(c, { role: "owner" });
  expect((await as(c, fresh, () => c.query("select public.my_subscription() as s"))).rows[0].s).toBeNull();
  const { owner } = await approvedOwner();
  const s = (await as(c, owner, () => c.query("select public.my_subscription() as s"))).rows[0].s;
  expect(s).toMatchObject({ plan_key: "premium", status: "trialing", premium: true, pending: null, last_rejection: null });
  expect(s.days_left).toBe(14);
});

test("sweep expires ended rows and reminds once", async () => {
  const { owner: ending } = await approvedOwner();
  const { owner: ended } = await approvedOwner();
  await c.query("update public.subscriptions set current_period_end = now() + interval '2 days' where user_id = $1", [ending]);
  await c.query("update public.subscriptions set current_period_end = now() - interval '1 hour' where user_id = $1", [ended]);
  await asService(c, () => c.query("select public.sweep_subscriptions()"));
  await asService(c, () => c.query("select public.sweep_subscriptions()"));
  expect(await notes(ending, "subscription_ending")).toBe(1);
  expect((await sub(ended))[0].status).toBe("expired");
  expect(await notes(ended, "subscription_expired")).toBe(1);
  expect((await sub(ending))[0].status).toBe("trialing");
});

test("sweep is service-only", async () => {
  const { owner } = await approvedOwner();
  await expectDenied(as(c, owner, () => c.query("select public.sweep_subscriptions()")));
});

test("activeTrial fixture gives a live premium trial", async () => {
  const owner = await createUser(c, { role: "owner" });
  await activeTrial(c, owner);
  expect(await premium(owner)).toBe(true);
});

test("the admin's own session can read a subscription payment's plan (finance queue)", async () => {
  const { owner } = await approvedOwner();
  const pay = await inReview(owner);
  const rows = (await as(c, admin, () => c.query("select p.plan_id, pl.name from public.payments p join public.plans pl on pl.id = p.plan_id where p.id = $1", [pay]))).rows;
  expect(rows).toHaveLength(1);
});

test("a period that has ended reads as expired even before the daily sweep", async () => {
  const { owner } = await approvedOwner();
  await c.query("update public.subscriptions set current_period_end = now() - interval '1 hour' where user_id = $1", [owner]);
  const s = (await as(c, owner, () => c.query("select public.my_subscription() as s"))).rows[0].s;
  expect(s).toMatchObject({ status: "expired", premium: false, days_left: 0 });
});
