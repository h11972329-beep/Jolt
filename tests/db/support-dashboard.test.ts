import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError, makeAdmin } from "./helpers";
import { createProperty, draftProvider, onlineOrder, paidReadyBooking, payTarget } from "./fixtures";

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

const guestFile = (token: string, subject = "تأخر تسليم المفتاح", body = "انتظرنا ساعة عند البوابة بلا رد") =>
  as(c, null, () => c.query("select public.guest_file_complaint($1, $2, $3) r", [token, subject, body]));
const guestList = async (token: string) =>
  (await as(c, null, () => c.query("select * from public.guest_complaints($1)", [token]))).rows;
const resolve = (id: string, resolution: string | null = "تواصلنا مع المالك وأعدنا جزءاً من المبلغ") =>
  as(c, admin, () => c.query("select public.admin_update_complaint($1, 'resolved', $2)", [id, resolution]));

test("a guest files a complaint on their booking", async () => {
  const b = await paidReadyBooking(c);
  expect((await guestFile(b.token)).rows[0].r).toBe("ok");
  const row = (await c.query("select * from public.complaints where booking_id = $1", [b.id])).rows[0];
  expect(row).toMatchObject({ reporter_kind: "guest", reporter_phone: b.phone, property_id: b.prop, status: "open" });
  const list = await guestList(b.token);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ subject: "تأخر تسليم المفتاح", status: "open" });
});

test("guest token must match", async () => {
  const a = await paidReadyBooking(c);
  const b = await paidReadyBooking(c);
  await guestFile(a.token);
  await expectError(guestFile("deadbeef".repeat(6)), "NOT_FOUND");
  expect(await guestList(b.token)).toHaveLength(0);
  expect(await guestList("deadbeef".repeat(6))).toHaveLength(0);
});

test("a guest complaint on an order", async () => {
  const o = await onlineOrder(c);
  await guestFile(o.token, "الآلة لم تصل", "الطلب متأخر ساعتين عن الموعد");
  const row = (await c.query("select * from public.complaints where service_order_id = $1", [o.id])).rows[0];
  expect(row).toMatchObject({ reporter_kind: "guest", reporter_phone: o.phone });
  expect(row.property_id).not.toBeNull();
});

test("subject and body are validated", async () => {
  const b = await paidReadyBooking(c);
  await expectError(guestFile(b.token, "ab"), "SUBJECT_INVALID");
  await expectError(guestFile(b.token, "عنوان سليم", "short"), "BODY_INVALID");
});

test("at most three open complaints per booking", async () => {
  const b = await paidReadyBooking(c);
  for (let i = 0; i < 3; i++) await guestFile(b.token);
  await expectError(guestFile(b.token), "TOO_MANY_OPEN");
  const first = (await c.query("select id from public.complaints where booking_id = $1 order by created_at limit 1", [b.id])).rows[0].id;
  await resolve(first);
  expect((await guestFile(b.token)).rows[0].r).toBe("ok");
});

test("an owner files a complaint, optionally about their own booking", async () => {
  const mine = await paidReadyBooking(c);
  const theirs = await paidReadyBooking(c);
  const { rows } = await as(c, mine.owner, () =>
    c.query("select public.file_complaint($1, $2, $3) id", ["ضيف مزعج", "الضيف ترك الشاليه في حالة سيئة جداً", mine.id]));
  const row = (await c.query("select * from public.complaints where id = $1", [rows[0].id])).rows[0];
  expect(row).toMatchObject({ reporter_kind: "owner", reporter_user_id: mine.owner, booking_id: mine.id, property_id: mine.prop });
  await expectError(as(c, mine.owner, () =>
    c.query("select public.file_complaint($1, $2, $3)", ["ضيف مزعج", "الضيف ترك الشاليه في حالة سيئة", theirs.id])), "NOT_FOUND");

  const p = await draftProvider(c);
  const pr = await as(c, p.user, () => c.query("select public.file_complaint($1, $2, null) id", ["مشكلة في الدفع", "لم تصلني مستحقات الأسبوع الماضي"]));
  expect((await c.query("select reporter_kind from public.complaints where id = $1", [pr.rows[0].id])).rows[0].reporter_kind).toBe("provider");
});

test("resolving needs a resolution and notifies the guest by sms", async () => {
  const b = await paidReadyBooking(c);
  await guestFile(b.token);
  const id = (await c.query("select id from public.complaints where booking_id = $1", [b.id])).rows[0].id;
  await as(c, admin, () => c.query("select public.admin_update_complaint($1, 'in_progress', null, true)", [id]));
  expect((await c.query("select assigned_to, status from public.complaints where id = $1", [id])).rows[0]).toMatchObject({ assigned_to: admin, status: "in_progress" });
  await expectError(resolve(id, ""), "RESOLUTION_REQUIRED");
  await resolve(id);
  const n = await c.query("select channel, payload from public.notifications where phone = $1 and type = 'complaint_resolved'", [b.phone]);
  expect(n.rows[0].channel).toBe("sms");
  expect(n.rows[0].payload.resolution).toBe("تواصلنا مع المالك وأعدنا جزءاً من المبلغ");
  expect((await guestList(b.token))[0]).toMatchObject({ status: "resolved", resolution: "تواصلنا مع المالك وأعدنا جزءاً من المبلغ" });
});

test("dashboard stats exclude test money", async () => {
  const stats = async () => (await as(c, admin, () => c.query("select public.admin_dashboard_stats() s"))).rows[0].s;
  const s0 = await stats();
  const real = await paidReadyBooking(c);
  await payTarget(c, "booking", real.token, real.amount);
  const fake = await paidReadyBooking(c);
  await payTarget(c, "booking", fake.token, fake.amount, 0, true);
  await c.query("update public.bookings set is_test = true where tracking_token = $1", [fake.token]);
  const txn = (isTest: boolean, amt: number) => JSON.stringify({ is_test: isTest, entries: [{ account: "platform", amount: amt }, { account: "gateway", amount: -amt }] });
  await c.query("select public.post_ledger($1::jsonb)", [txn(false, 2000)]);
  await c.query("select public.post_ledger($1::jsonb)", [txn(true, 1000)]);
  const s1 = await stats();
  expect(Number(s1.collected) - Number(s0.collected)).toBe(real.amount);
  expect(Number(s1.platform_earnings) - Number(s0.platform_earnings)).toBe(2000);
  expect(Number(s1.bookings_30d.total) - Number(s0.bookings_30d.total)).toBe(1);
  expect(s1.properties).toHaveProperty("bookable");
  expect(s1).toHaveProperty("complaints_open");
  expect(s1).toHaveProperty("inquiries_new");
});

test("map points list properties and provider cities", async () => {
  const owner = await createUser(c, { role: "owner" });
  const withCoords = await createProperty(c, owner, { lat: 24.8, lng: 46.6 });
  const without = await createProperty(c, owner);
  const p = await draftProvider(c);
  await c.query("update public.service_providers set status = 'approved' where id = $1", [p.providerId]);
  const m = (await as(c, admin, () => c.query("select public.admin_map_points() m"))).rows[0].m;
  const a = m.properties.find((x: { id: string }) => x.id === withCoords);
  const b = m.properties.find((x: { id: string }) => x.id === without);
  expect(a).toMatchObject({ lat: 24.8, lng: 46.6, city: "الرياض" });
  expect(b.lat).toBeNull();
  const riyadh = m.provider_cities.find((x: { city: string }) => x.city === "الرياض");
  expect(riyadh.count).toBeGreaterThanOrEqual(1);
  expect(riyadh.lat).not.toBeNull();
});

test("refuses a non-admin", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = "00000000-0000-0000-0000-000000000000";
  await expectError(as(c, owner, () => c.query("select public.admin_update_complaint($1, 'closed', 'تم')", [id])), "NOT_FOUND");
  await expectError(as(c, owner, () => c.query("select public.admin_update_inquiry($1, 'closed')", [id])), "NOT_FOUND");
  await expectError(as(c, owner, () => c.query("select public.admin_dashboard_stats()")), "NOT_FOUND");
  await expectError(as(c, owner, () => c.query("select public.admin_map_points()")), "NOT_FOUND");
});
