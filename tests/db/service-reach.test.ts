import { afterAll, beforeAll, expect, test } from "vitest";
import type pg from "pg";
import { as, createUser, db, expectDenied } from "./helpers";
import { createProperty, expireSubscription, premiumOwnerWithEnabledService, type Market } from "./fixtures";

let c: pg.Client;
let m: Market;

beforeAll(async () => {
  c = await db();
  m = await premiumOwnerWithEnabledService(c);
});
afterAll(async () => {
  await c.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  await c.end();
});

async function order(prop: string, status: string) {
  await c.query(
    `insert into public.service_orders (property_id, service_id, provider_id, guest_name, guest_phone, scheduled_at, price, total, payment_method, status)
     values ($1, $2, $3, 'سارة', '0555000000', now() + interval '1 day', 30000, 30000, 'cash', $4)`,
    [prop, m.serviceId, m.provider.providerId, status]);
}
const reach = (who: string) => as(c, who, async () => (await c.query("select * from public.my_service_reach()")).rows);

test("a provider sees each chalet showing their service, with its orders", async () => {
  await order(m.prop, "completed");
  await order(m.prop, "accepted");
  await order(m.prop, "pending_payment"); // never placed: not counted
  await order(m.prop, "expired");         // never answered: not counted
  const rows = await reach(m.provider.user);
  const row = rows.find((r) => r.property_id === m.prop);
  expect(row).toMatchObject({ service_id: m.serviceId, shown: true, orders: 2, completed: 1 });
  expect(row.property_name).toBeTruthy();
  expect(row.city).toBeTruthy();
  expect(Object.keys(row)).not.toEqual(expect.arrayContaining(["owner_id"]));
  expect(Object.keys(row).some((k) => /phone|owner|guest/.test(k))).toBe(false);
});

test("a chalet whose owner's subscription ended still lists its orders, marked as not shown", async () => {
  await expireSubscription(c, m.owner);
  const row = (await reach(m.provider.user)).find((r) => r.property_id === m.prop);
  expect(row).toMatchObject({ shown: false, orders: 2 });
});

test("a chalet that hid the service and never ordered is not listed", async () => {
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner, { status: "active", address: "حي الملقا", lat: 24.8, lng: 46.6 });
  await c.query("insert into public.property_services (property_id, service_id, enabled) values ($1, $2, false)", [prop, m.serviceId]);
  expect((await reach(m.provider.user)).some((r) => r.property_id === prop)).toBe(false);
});

test("someone else's reach is never visible", async () => {
  const other = await createUser(c, { role: "provider" });
  expect(await reach(other)).toEqual([]);
  await expectDenied(as(c, null, () => c.query("select * from public.my_service_reach()")));
});
