import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectDenied, expectError } from "./helpers";
import { completeProvider, draftProvider, insertBooking, premiumOwnerWithEnabledService, type Market } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  await c?.end();
});

let n = 0;
const phone = () => `05${String(Date.now() % 1e6).padStart(6, "0")}${String(n++ % 100).padStart(2, "0")}`;
const inHours = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();

async function otp(p: string): Promise<string> {
  await asService(c, () => c.query("select public.request_otp($1)", [p]));
  return (await c.query("select payload->>'code' code from public.notifications where phone = $1 and type = 'otp' order by created_at desc limit 1", [p])).rows[0].code;
}

type OrderOpts = { service?: string; prop?: string; at?: string; method?: string; phone?: string; code?: string; notes?: string | null };
async function qr(m: Market, o: OrderOpts = {}) {
  const ph = o.phone ?? phone();
  const code = o.code ?? (await otp(ph));
  const { rows } = await as(c, null, () => c.query("select * from public.create_service_order_qr($1, $2, $3, $4, $5, $6, $7, $8)",
    [o.prop ?? m.prop, o.service ?? m.serviceId, o.at ?? inHours(2), o.method ?? "cash", "سارة", ph, code, o.notes ?? null]));
  return { ...rows[0], phone: ph } as { reference: string | null; tracking_token: string | null; error: string | null; phone: string };
}
const orderRow = async (token: string) => (await c.query("select * from public.service_orders where tracking_token = $1", [token])).rows[0];
const act = (who: string, id: string, action: string, note: string | null = null) =>
  as(c, who, () => c.query("select public.provider_order_action($1, $2, $3) r", [id, action, note]));

test("guest_services lists only enabled, covered, active services of a premium chalet under a reviewed rule", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const list = async () => (await as(c, null, () => c.query("select * from public.guest_services($1)", [m.prop]))).rows;
  const rows = await list();
  expect(rows.map((r) => r.service_id)).toEqual([m.serviceId]);
  expect(rows[0]).toMatchObject({ price: "30000", delivery_fee: "5000", travel_minutes: 40, accepts_cash: true });
  expect(Object.keys(rows[0])).not.toContain("business_name");

  const extra = await completeProvider(c, m.provider);
  await as(c, m.admin, () => c.query("select public.admin_review_service($1, 'approve', null)", [extra]));
  expect((await list()).map((r) => r.service_id)).toEqual([m.serviceId]); // not enabled by the owner

  await c.query("update public.commission_rules set needs_review = true where id = $1", [m.ruleId]);
  expect(await list()).toEqual([]);
  await c.query("update public.commission_rules set needs_review = false where id = $1", [m.ruleId]);

  await c.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  expect(await list()).toEqual([]);
  await c.query("update public.feature_flags set enabled = true where key = 'services_marketplace'");

  await c.query("update public.users set selected_plan_id = (select id from public.plans where key = 'basic') where id = $1", [m.owner]);
  expect(await list()).toEqual([]);
});

test("create_service_order_qr places a cash order with snapshot, fee, total, respond_by, eta and notifications", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const r = await qr(m, { notes: "قرب المسبح" });
  expect(r.error).toBeNull();
  expect(r.reference).toMatch(/^SRV/);
  const o = await orderRow(r.tracking_token!);
  expect(o).toMatchObject({ status: "awaiting_provider", payment_method: "cash", price: "30000", delivery_fee: "5000", total: "35000",
    eta_minutes: 40, guest_name: "سارة", guest_phone: r.phone, booking_id: null, provider_id: m.provider.providerId });
  expect(Math.abs(new Date(o.respond_by).getTime() - Date.now() - 15 * 60e3)).toBeLessThan(60e3);
  expect(o.commission_snapshot).toMatchObject({ rule_id: m.ruleId, scope: "provider", provider_pct: 7333, owner_pct: 2667, platform_pct: 0 });
  const msgs = (await c.query("select sender, body from public.order_messages where order_id = $1", [o.id])).rows;
  expect(msgs).toEqual([{ sender: "guest", body: "قرب المسبح" }]);
  const notes = (await c.query("select type, channel from public.notifications where payload->>'reference' = $1 order by type", [o.reference])).rows;
  expect(notes).toEqual([{ type: "service_order_new", channel: "in_app" }, { type: "service_order_received", channel: "sms" }]);
});

test("the QR path refuses each broken rule with its own code", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const refuse = async (code: string, o: OrderOpts) => expectError(qr(m, o), code);

  await refuse("ONLINE_UNAVAILABLE", { method: "online" });
  await refuse("TIME_INVALID", { at: inHours(-1) });
  await refuse("TIME_INVALID", { at: inHours(24 * 15) });
  await refuse("NOTES_TOO_LONG", { notes: "x".repeat(301) });

  await c.query("update public.service_providers set accepts_cash = false where id = $1", [m.provider.providerId]);
  await refuse("CASH_NOT_ACCEPTED", {});
  await c.query("update public.service_providers set accepts_cash = true where id = $1", [m.provider.providerId]);

  // Sunday–Thursday 08:00–12:00 only; a Friday 10:00 order is outside.
  await c.query("insert into public.service_availability (service_id, weekdays, start_time, end_time) values ($1, '{0,1,2,3,4}', '08:00', '12:00')", [m.serviceId]);
  const friday = (await c.query(`select ((d + time '10:00') at time zone 'Asia/Riyadh') as t
    from (select (now() at time zone 'Asia/Riyadh')::date + ((5 - extract(dow from now() at time zone 'Asia/Riyadh')::int + 7) % 7 + 7) as d) x`)).rows[0].t.toISOString();
  await refuse("NOT_AVAILABLE_AT_TIME", { at: friday });
  const thursday = new Date(new Date(friday).getTime() - 864e5).toISOString();
  const ok = await qr(m, { at: thursday });
  expect(ok.error).toBeNull();
  await c.query("insert into public.service_availability (service_id, exception_date, available) values ($1, ($2::timestamptz at time zone 'Asia/Riyadh')::date, false)", [m.serviceId, thursday]);
  await refuse("NOT_AVAILABLE_AT_TIME", { at: thursday });
  await c.query("delete from public.service_availability where service_id = $1", [m.serviceId]);

  const badPhone = phone();
  const real = await otp(badPhone);
  const bad = await qr(m, { phone: badPhone, code: real === "000000" ? "111111" : "000000" });
  expect(bad).toMatchObject({ error: "OTP_INVALID", reference: null });

  const ph = phone();
  for (let i = 0; i < 3; i++) expect((await qr(m, { phone: ph, code: await otpAfterReset(ph) })).error).toBeNull();
  await refuse("TOO_MANY_ORDERS", { phone: ph, code: await otpAfterReset(ph) });

  await c.query("update public.commission_rules set needs_review = true where id = $1", [m.ruleId]);
  await refuse("NO_COMMISSION_RULE", {});
  await c.query("update public.commission_rules set needs_review = false where id = $1", [m.ruleId]);

  await as(c, m.owner, () => c.query("update public.property_services set enabled = false where property_id = $1", [m.prop]));
  await refuse("SERVICE_UNAVAILABLE", {});
  await as(c, m.owner, () => c.query("update public.property_services set enabled = true where property_id = $1", [m.prop]));

  await c.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  await refuse("SERVICES_CLOSED", {});
  await c.query("update public.feature_flags set enabled = true where key = 'services_marketplace'");
  await c.query("update public.users set selected_plan_id = (select id from public.plans where key = 'basic') where id = $1", [m.owner]);
  await refuse("SERVICES_CLOSED", {});
});

/** request_otp allows 3 per phone per 15 minutes; tests that need more age the old ones. */
async function otpAfterReset(p: string) {
  await c.query("update public.otp_verifications set created_at = created_at - interval '1 hour' where phone = $1", [p]);
  return otp(p);
}

test("a provider in another city is never orderable", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  await c.query("delete from public.provider_coverage where provider_id = $1", [m.provider.providerId]);
  await expectError(qr(m), "SERVICE_UNAVAILABLE");
});

test("the booking path uses the booking's guest and refuses an unconfirmed booking or a time outside the stay", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const b = await insertBooking(c, m.prop, day(1), day(3));
  const guestPhone = phone();
  await c.query("insert into public.booking_guests (booking_id, name, phone, guests_count) values ($1, 'خالد', $2, 4)", [b.id, guestPhone]);
  const token = (await c.query("select tracking_token from public.bookings where id = $1", [b.id])).rows[0].tracking_token;
  const place = (at: string, tok = token) => as(c, null, () =>
    c.query("select * from public.create_service_order_booking($1, $2, $3, 'cash', null)", [tok, m.serviceId, at]));
  const inStay = `${day(2)}T15:00:00+03:00`;
  const r = (await place(inStay)).rows[0];
  const o = await orderRow(r.tracking_token);
  expect(o).toMatchObject({ booking_id: b.id, guest_name: "خالد", guest_phone: guestPhone, status: "awaiting_provider" });
  await expectError(place(`${day(5)}T15:00:00+03:00`), "TIME_INVALID");
  await expectError(place(inStay, "f".repeat(48)), "NOT_FOUND");
  await c.query("update public.bookings set status = 'pending_approval' where id = $1", [b.id]);
  await expectError(place(inStay), "NOT_FOUND");
  const list = (await as(c, null, () => c.query("select public.booking_orders($1) j", [token]))).rows[0].j;
  expect(list).toEqual([expect.objectContaining({ reference: r.reference, status: "awaiting_provider", total: 35000 })]);
});

test("commission_rule_for picks service over provider over category over global, then the latest", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const cat = (await c.query("select category_id from public.services where id = $1", [m.serviceId])).rows[0].category_id;
  const pick = async () => (await c.query("select (public.commission_rule_for($1)).id", [m.serviceId])).rows[0].id;
  expect(await pick()).toBe(m.ruleId);
  const later = (await c.query("insert into public.commission_rules (scope, scope_id, provider_pct, owner_pct, platform_pct) values ('provider', $1, 7000, 2000, 1000) returning id", [m.provider.providerId])).rows[0].id;
  expect(await pick()).toBe(later);
  const svc = (await c.query("insert into public.commission_rules (scope, scope_id, provider_pct, owner_pct, platform_pct) values ('service', $1, 8000, 2000, 0) returning id", [m.serviceId])).rows[0].id;
  expect(await pick()).toBe(svc); // the service rule is narrower than its provider's rule (spec §6: most specific applies)
  await c.query("update public.commission_rules set active = false where scope = 'provider' and scope_id = $1", [m.provider.providerId]);
  await c.query("insert into public.commission_rules (scope, scope_id, provider_pct, owner_pct, platform_pct) values ('category', $1, 9000, 1000, 0)", [String(cat)]);
  expect(await pick()).toBe(svc);
  await c.query("update public.commission_rules set active = false where id = $1", [svc]);
  expect((await c.query("select (public.commission_rule_for($1)).scope", [m.serviceId])).rows[0].scope).toBe("category");
  await c.query("update public.commission_rules set active = false where scope = 'category' and scope_id = $1", [String(cat)]);
  expect((await c.query("select (public.commission_rule_for($1)).scope", [m.serviceId])).rows[0].scope).toBe("global");
  await c.query("update public.commission_rules set effective_from = now() + interval '1 day' where id = $1", [svc]);
  await c.query("update public.commission_rules set active = true where id = $1", [svc]);
  expect((await c.query("select (public.commission_rule_for($1)).scope", [m.serviceId])).rows[0].scope).toBe("global");
  await expectDenied(as(c, m.owner, () => c.query("select public.commission_rule_for($1)", [m.serviceId])));
});

test("the provider walks an order to completion; completion writes one commission and a balanced ledger", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const r = await qr(m);
  const o = await orderRow(r.tracking_token!);
  await c.query("update public.commission_rules set owner_pct = 1000, provider_pct = 9000 where id = $1", [m.ruleId]); // snapshot unaffected
  for (const a of ["accept", "on_the_way", "arrived"]) await act(m.provider.user, o.id, a);
  await expectError(act(m.provider.user, o.id, "accept"), "BAD_TRANSITION");
  await act(m.provider.user, o.id, "complete");
  const done = await orderRow(r.tracking_token!);
  expect(done.status).toBe("completed");
  for (const k of ["accepted_at", "on_the_way_at", "arrived_at", "completed_at"]) expect(done[k]).not.toBeNull();
  const com = (await c.query("select * from public.commissions where service_order_id = $1", [o.id])).rows;
  expect(com).toHaveLength(1);
  // base 30000 (delivery excluded): owner floor(30000*2667/10000)=8001, platform 0, provider the rest 21999.
  expect(com[0]).toMatchObject({ base_amount: "30000", owner_amount: "8001", platform_amount: "0", provider_amount: "21999", property_id: m.prop });
  const led = (await c.query("select account, amount from public.ledger_entries where ref_id = $1 order by account", [o.id])).rows;
  expect(led).toEqual([
    { account: `cash_receivable:${m.provider.providerId}`, amount: "-8001" },
    { account: `owner:${m.owner}`, amount: "8001" },
  ]);
  await expectError(act(m.provider.user, o.id, "complete"), "BAD_TRANSITION");
  expect((await c.query("select count(*)::int n from public.commissions where service_order_id = $1", [o.id])).rows[0].n).toBe(1);
  const owner = (await as(c, m.owner, () => c.query("select status, owner_amount from public.owner_service_orders where id = $1", [o.id]))).rows[0];
  expect(owner).toEqual({ status: "completed", owner_amount: "8001" });
  expect((await c.query("select count(*)::int n from public.notifications where user_id = $1 and type = 'service_order_completed'", [m.owner])).rows[0].n).toBe(1);
});

test("a cash order whose owner and platform shares are zero writes a commission and no ledger txn", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  await c.query("update public.commission_rules set provider_pct = 10000, owner_pct = 0 where id = $1", [m.ruleId]);
  const o = await orderRow((await qr(m)).tracking_token!);
  for (const a of ["accept", "on_the_way", "arrived", "complete"]) await act(m.provider.user, o.id, a);
  expect((await c.query("select provider_amount from public.commissions where service_order_id = $1", [o.id])).rows[0].provider_amount).toBe("30000");
  expect((await c.query("select count(*)::int n from public.ledger_entries where ref_id = $1", [o.id])).rows[0].n).toBe(0);
});

test("providers cannot update orders directly or act on another provider's order", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const o = await orderRow((await qr(m)).tracking_token!);
  const upd = await as(c, m.provider.user, () => c.query("update public.service_orders set status = 'completed' where id = $1", [o.id]));
  expect(upd.rowCount).toBe(0);
  const other = await draftProvider(c);
  await expectError(act(other.user, o.id, "accept"), "NOT_FOUND");
  await expectError(act(m.provider.user, o.id, "dance"), "BAD_TRANSITION");
  await expectError(act(m.provider.user, o.id, "reject", "x".repeat(301)), "NOTE_TOO_LONG");
  await act(m.provider.user, o.id, "reject", "الآلة في الصيانة");
  expect((await orderRow(o.tracking_token)).status).toBe("rejected");
  expect((await c.query("select count(*)::int n from public.notifications where phone = $1 and type = 'service_order_rejected'", [o.guest_phone])).rows[0].n).toBe(1);
});

test("accepting after respond_by raises EXPIRED and leaves the order expired; expiry runs once", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const a = await orderRow((await qr(m)).tracking_token!);
  const b = await orderRow((await qr(m)).tracking_token!);
  await c.query("update public.service_orders set respond_by = now() - interval '1 minute' where id = $1", [a.id]);
  expect((await act(m.provider.user, a.id, "accept")).rows[0].r).toBe("EXPIRED");
  expect((await orderRow(a.tracking_token)).status).toBe("expired");
  await c.query("update public.service_orders set respond_by = now() - interval '1 minute' where id = $1", [b.id]);
  expect((await c.query("select public.expire_stale_orders() n")).rows[0].n).toBeGreaterThanOrEqual(1);
  expect((await orderRow(b.tracking_token)).status).toBe("expired");
  await c.query("select public.expire_stale_orders()");
  await as(c, m.provider.user, () => c.query("select public.expire_my_orders()"));
  await expectDenied(as(c, null, () => c.query("select public.expire_my_orders()")));
  await expectDenied(as(c, m.provider.user, () => c.query("select public.expire_stale_orders()")));
  for (const o of [a, b]) {
    const ns = (await c.query("select channel from public.notifications where payload->>'reference' = $1 and type = 'service_order_expired' order by channel", [o.reference])).rows;
    expect(ns).toEqual([{ channel: "in_app" }, { channel: "sms" }]);
  }
});

test("order_by_token shows one order, hides the provider's phone until accepted, and ignores bad tokens", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const r = await qr(m);
  const get = async (t: string) => (await as(c, null, () => c.query("select public.order_by_token($1) j", [t]))).rows[0].j;
  const j = await get(r.tracking_token!);
  expect(j).toMatchObject({ reference: r.reference, status: "awaiting_provider", total: 35000, eta_minutes: 40,
    service: expect.objectContaining({ name: "آلة آيسكريم" }), property: expect.objectContaining({ slug: expect.any(String) }) });
  expect(j.provider_phone).toBeNull();
  expect(JSON.stringify(j)).not.toContain("مؤسسة المرح");
  const o = await orderRow(r.tracking_token!);
  await act(m.provider.user, o.id, "accept");
  expect((await get(r.tracking_token!)).provider_phone).toBe("0555555555");
  expect(await get("nope")).toBeNull();
  expect(await get("a".repeat(48))).toBeNull();
});

test("guest messages: limits, closed orders, and provider isolation", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const r = await qr(m);
  const o = await orderRow(r.tracking_token!);
  const say = (body: string) => as(c, null, () => c.query("select public.guest_send_message($1, $2)", [r.tracking_token, body]));
  await expectError(say("   "), "MESSAGE_INVALID");
  await expectError(say("x".repeat(1001)), "MESSAGE_INVALID");
  await say("متى تصل؟");
  await as(c, m.provider.user, () => c.query("select public.provider_send_message($1, $2)", [o.id, "بعد ساعة"]));
  const other = await draftProvider(c);
  await expectError(as(c, other.user, () => c.query("select public.provider_send_message($1, 'x')", [o.id])), "NOT_FOUND");
  expect((await as(c, other.user, () => c.query("select * from public.order_messages where order_id = $1", [o.id]))).rowCount).toBe(0);
  await expectDenied(as(c, m.provider.user, () => c.query("insert into public.order_messages (order_id, sender, body) values ($1, 'provider', 'x')", [o.id])));
  const thread = (await as(c, null, () => c.query("select public.order_by_token($1) j", [r.tracking_token]))).rows[0].j.messages;
  expect(thread.map((x: { sender: string; body: string }) => [x.sender, x.body])).toEqual([["guest", "متى تصل؟"], ["provider", "بعد ساعة"]]);
  await c.query("insert into public.order_messages (order_id, sender, body) select $1, 'guest', 'x' from generate_series(1, 29)", [o.id]);
  await expectError(say("واحدة زيادة"), "MESSAGE_RATE_LIMIT");
  await c.query("delete from public.order_messages where order_id = $1", [o.id]);
  await act(m.provider.user, o.id, "reject");
  await expectError(say("مرحبا"), "ORDER_CLOSED");
});

test("owners see only their chalets' orders", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const o = await orderRow((await qr(m)).tracking_token!);
  const mine = (await as(c, m.owner, () => c.query("select id, respond_by, owner_amount from public.owner_service_orders"))).rows;
  expect(mine.map((x) => x.id)).toContain(o.id);
  expect(mine.find((x) => x.id === o.id)?.owner_amount).toBeNull();
  const stranger = await createUser(c, { role: "owner" });
  expect((await as(c, stranger, () => c.query("select id from public.owner_service_orders where id = $1", [o.id]))).rowCount).toBe(0);
});

test("providers and owners cannot read guest tracking tokens; providers still read the columns their pages use", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const r = await qr(m);
  const o = await orderRow(r.tracking_token!);
  await expectDenied(as(c, m.provider.user, () => c.query("select tracking_token from public.service_orders where id = $1", [o.id])));
  await expectDenied(as(c, m.provider.user, () => c.query("select * from public.service_orders where id = $1", [o.id])));
  const ok = await as(c, m.provider.user, () => c.query(
    "select id, reference, status, scheduled_at, respond_by, total, price, delivery_fee, eta_minutes, guest_name, guest_phone, accepted_at, on_the_way_at, arrived_at, completed_at, commission_snapshot, property_id, service_id from public.service_orders where id = $1", [o.id]));
  expect(ok.rows).toHaveLength(1);
  await expectDenied(as(c, m.owner, () => c.query("select tracking_token from public.service_orders")));
});

test("accept and reject racing on one order end in one state: the second waits on the row lock and gets BAD_TRANSITION", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const o = await orderRow((await qr(m)).tracking_token!);
  const c2 = await db();
  try {
    await c.query("begin");
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: m.provider.user, role: "authenticated" })]);
    expect((await c.query("select public.provider_order_action($1, 'accept', null) r", [o.id])).rows[0].r).toBeNull();
    const rejecting = as(c2, m.provider.user, () => c2.query("select public.provider_order_action($1, 'reject', 'زحمة') r", [o.id]));
    await new Promise((res) => setTimeout(res, 300));
    await c.query("commit");
    await expectError(rejecting, "BAD_TRANSITION");
  } finally {
    await c.query("rollback").catch(() => {});
    await c2.end();
  }
  expect((await c.query("select status from public.service_orders where id = $1", [o.id])).rows[0].status).toBe("accepted");
});

test("a real booking token from another chalet cannot order this chalet's service", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const other = await premiumOwnerWithEnabledService(c);
  const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const b = await insertBooking(c, other.prop, day(1), day(3));
  await c.query("insert into public.booking_guests (booking_id, name, phone, guests_count) values ($1, 'خالد', $2, 2)", [b.id, phone()]);
  const token = (await c.query("select tracking_token from public.bookings where id = $1", [b.id])).rows[0].tracking_token;
  await expectError(as(c, null, () => c.query("select * from public.create_service_order_booking($1, $2, $3, 'cash', null)",
    [token, m.serviceId, `${day(2)}T15:00:00+03:00`])), "SERVICE_UNAVAILABLE");
});
