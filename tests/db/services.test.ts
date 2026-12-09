import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError } from "./helpers";
import { createProperty } from "./fixtures";

let c: pg.Client;
let riyadh: number;
beforeAll(async () => {
  c = await db();
  riyadh = (await c.query("select id from public.cities where name_ar = 'الرياض'")).rows[0].id;
});
afterAll(async () => c?.end());

async function provider(approved = true) {
  const user = await createUser(c, { role: "provider" });
  const { rows } = await as(c, user, () =>
    c.query(
      "insert into public.service_providers (user_id, business_name, contact_phone, base_city_id, lat, lng) values ($1, 'مؤسسة المرح', '0555555555', $2, 24.7, 46.6) returning id",
      [user, riyadh],
    ),
  );
  const pid = rows[0].id as string;
  if (approved) await c.query("update public.service_providers set status = 'approved' where id = $1", [pid]);
  await as(c, user, () =>
    c.query("insert into public.provider_coverage (provider_id, city_id, delivery_fee, travel_minutes) values ($1, $2, 5000, 40)", [pid, riyadh]),
  );
  const cat = (await c.query("select id from public.service_categories where key = 'sweets_machines'")).rows[0].id;
  const svc = await as(c, user, () =>
    c.query(
      "insert into public.services (provider_id, category_id, name, price, rental_duration_minutes) values ($1, $2, 'آلة آيسكريم', 30000, 240) returning id",
      [pid, cat],
    ),
  );
  const serviceId = svc.rows[0].id as string;
  await c.query("update public.services set status = 'active' where id = $1", [serviceId]);
  return { user, providerId: pid, serviceId };
}

async function order(propertyId: string, p: { providerId: string; serviceId: string }, bookingId: string | null = null) {
  const { rows } = await c.query(
    `insert into public.service_orders (booking_id, property_id, service_id, provider_id, scheduled_at, price, delivery_fee, total, payment_method, status, guest_name, guest_phone)
     values ($1, $2, $3, $4, now() + interval '1 day', 30000, 5000, 35000, 'cash', 'awaiting_provider', 'عميل', '0511111111') returning id`,
    [bookingId, propertyId, p.serviceId, p.providerId],
  );
  return rows[0].id as string;
}

test("4 categories seeded in order", async () => {
  const { rows } = await c.query("select key, name_ar from public.service_categories order by sort_order");
  expect(rows.map((r) => r.key)).toEqual(["entertainment", "events", "beverage_carts", "sweets_machines"]);
  expect(rows[1].name_ar).toBe("تجهيز المناسبات والحفلات");
});

test("owner cannot read provider contact", async () => {
  const p = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  await order(prop, p);
  const res = await as(c, owner, async () => ({
    providers: (await c.query("select * from public.service_providers")).rows,
    orders: await c.query("select * from public.owner_service_orders"),
  }));
  expect(res.providers).toEqual([]);
  expect(res.orders.rows).toHaveLength(1);
  const cols = res.orders.fields.map((f) => f.name);
  for (const hidden of ["provider_id", "business_name", "contact_phone", "lat", "lng"]) expect(cols).not.toContain(hidden);
});

test("owner sees only orders on own properties", async () => {
  const p = await provider();
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const propA = await createProperty(c, a, { status: "active" });
  await order(propA, p);
  const rows = await as(c, b, async () => (await c.query("select * from public.owner_service_orders")).rows);
  expect(rows).toEqual([]);
});

test("anon sees active approved services via public_services without contact columns", async () => {
  const p = await provider(true);
  const hidden = await provider(false);
  const res = await as(c, null, () => c.query("select * from public.public_services where id = any($1)", [[p.serviceId, hidden.serviceId]]));
  expect(res.rows.map((r) => r.id)).toEqual([p.serviceId]);
  const cols = res.fields.map((f) => f.name);
  for (const hiddenCol of ["provider_id", "business_name", "contact_phone", "lat", "lng", "user_id"]) expect(cols).not.toContain(hiddenCol);
  expect(res.rows[0].coverage[0]).toMatchObject({ city_id: riyadh, delivery_fee: 5000, travel_minutes: 40 });
});

test("anon cannot read raw services or providers tables", async () => {
  await provider();
  const res = await as(c, null, async () => ({
    s: (await c.query("select * from public.services")).rows,
    p: (await c.query("select * from public.service_providers")).rows,
  }));
  expect(res).toEqual({ s: [], p: [] });
});

test("provider B cannot read provider A orders", async () => {
  const pa = await provider();
  const pb = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  const oid = await order(prop, pa);
  const rowsB = await as(c, pb.user, async () => (await c.query("select id from public.service_orders where id = $1", [oid])).rows);
  expect(rowsB).toEqual([]);
  const rowsA = await as(c, pa.user, async () => (await c.query("select id from public.service_orders where id = $1", [oid])).rows);
  expect(rowsA).toEqual([{ id: oid }]);
});

test("provider can accept but cannot change order total", async () => {
  const p = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  const oid = await order(prop, p);
  await as(c, p.user, () => c.query("update public.service_orders set status = 'accepted', accepted_at = now(), eta_minutes = 40 where id = $1", [oid]));
  await expectError(as(c, p.user, () => c.query("update public.service_orders set total = 1 where id = $1", [oid])), "PROVIDER_FORBIDDEN_FIELD");
});

test("provider cannot self-approve", async () => {
  const p = await provider(false);
  await expectError(as(c, p.user, () => c.query("update public.service_providers set status = 'approved' where id = $1", [p.providerId])), "ADMIN_ONLY_FIELD");
});

test("provider cannot self-activate a service", async () => {
  const p = await provider();
  await c.query("update public.services set status = 'pending_review' where id = $1", [p.serviceId]);
  await expectError(as(c, p.user, () => c.query("update public.services set status = 'active' where id = $1", [p.serviceId])), "ADMIN_ONLY_FIELD");
});

test("order without booking is allowed", async () => {
  const p = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  const oid = await order(prop, p, null);
  expect(oid).toBeTruthy();
});

test("owner manages services shown on own property only", async () => {
  const p = await provider();
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const propA = await createProperty(c, a, { status: "active" });
  await c.query("update public.users set selected_plan_id = (select id from public.plans where key = 'premium') where id = $1", [a]);
  await as(c, a, () => c.query("insert into public.property_services (property_id, service_id) values ($1, $2)", [propA, p.serviceId]));
  await expectDenied(as(c, b, () => c.query("insert into public.property_services (property_id, service_id) values ($1, $2)", [propA, p.serviceId])));
});

test("order messages visible to the assigned provider only", async () => {
  const pa = await provider();
  const pb = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  const oid = await order(prop, pa);
  await as(c, pa.user, () => c.query("insert into public.order_messages (order_id, sender, body) values ($1, 'provider', 'في الطريق')", [oid]));
  const rows = await as(c, pb.user, async () => (await c.query("select * from public.order_messages where order_id = $1", [oid])).rows);
  expect(rows).toEqual([]);
});

test("provider cannot jump an unpaid order to completed", async () => {
  const p = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  const oid = await order(prop, p);
  await c.query("update public.service_orders set status = 'pending_payment' where id = $1", [oid]);
  await expectError(as(c, p.user, () => c.query("update public.service_orders set status = 'completed' where id = $1", [oid])), "INVALID_TRANSITION");
});

test("provider walks the lifecycle and timestamps are server-set", async () => {
  const p = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  const oid = await order(prop, p);
  for (const s of ["accepted", "on_the_way", "arrived", "completed"]) {
    await as(c, p.user, () => c.query("update public.service_orders set status = $2, completed_at = '2020-01-01' where id = $1", [oid, s]));
  }
  const r = (await c.query("select status, completed_at > now() - interval '1 minute' fresh from public.service_orders where id = $1", [oid])).rows[0];
  expect(r).toEqual({ status: "completed", fresh: true });
  await expectError(as(c, p.user, () => c.query("update public.service_orders set status = 'refunded' where id = $1", [oid])), "INVALID_TRANSITION");
});

test("guards still apply inside SECURITY DEFINER functions", async () => {
  const p = await provider();
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active" });
  const oid = await order(prop, p);
  await c.query(`create or replace function public.test_definer_set_price(o uuid) returns void
    language sql security definer set search_path = public as $$ update public.service_orders set price = 1 where id = o $$`);
  try {
    await expectError(as(c, p.user, () => c.query("select public.test_definer_set_price($1)", [oid])), "PROVIDER_FORBIDDEN_FIELD");
  } finally {
    await c.query("drop function public.test_definer_set_price(uuid)");
  }
});
