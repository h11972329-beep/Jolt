import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

test("feature flags default to safe values", async () => {
  const { rows } = await c.query("select key, enabled from public.feature_flags order by key");
  expect(Object.fromEntries(rows.map((r) => [r.key, r.enabled]))).toEqual({
    public_marketing: false,
    owner_signup: true,
    stay_bookings: false,
    online_payments: false,
    services_marketplace: false,
    provider_signup: true,
    supplier_signup: true,
    supplier_product_prereview: true,
  });
});

test("anon can read a flag through flag()", async () => {
  const v = await as(c, null, async () => (await c.query("select public.flag('owner_signup') v")).rows[0].v);
  expect(v).toBe(true);
});

test("owner cannot change a feature flag", async () => {
  const owner = await createUser(c, { role: "owner" });
  const r = await as(c, owner, () => c.query("update public.feature_flags set enabled = true where key = 'stay_bookings'"));
  expect(r.rowCount).toBe(0);
  expect((await c.query("select enabled from public.feature_flags where key = 'stay_bookings'")).rows[0].enabled).toBe(false);
});

test("admin flag change writes audit row with before/after", async () => {
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  await as(c, admin, () => c.query("update public.feature_flags set enabled = true where key = 'provider_signup'"));
  await as(c, admin, () => c.query("update public.feature_flags set enabled = false where key = 'provider_signup'"));
  const { rows } = await c.query(
    "select actor_id, action, before ->> 'enabled' b, after ->> 'enabled' a from public.audit_logs where entity = 'feature_flags' and actor_id = $1 order by id",
    [admin],
  );
  // provider_signup starts true: first update true→true, second true→false
  expect(rows).toEqual([
    { actor_id: admin, action: "UPDATE", b: "true", a: "true" },
    { actor_id: admin, action: "UPDATE", b: "true", a: "false" },
  ]);
  await c.query("update public.feature_flags set enabled = true where key = 'provider_signup'");
});

test("audit_logs append-only", async () => {
  await expectError(c.query("update public.audit_logs set action = 'x'"), "APPEND_ONLY");
  await expectError(c.query("delete from public.audit_logs"), "APPEND_ONLY");
});

test("property changes are audited", async () => {
  const owner = await createUser(c, { role: "owner" });
  const city = (await c.query("select id from public.cities limit 1")).rows[0].id;
  const { rows } = await as(c, owner, () =>
    c.query("insert into public.properties (owner_id, slug, name, city_id) values ($1, $2, 'شاليه', $3) returning id", [owner, `audit-${Date.now()}`, city]),
  );
  const n = (await c.query("select count(*)::int n from public.audit_logs where entity = 'properties' and entity_id = $1", [rows[0].id])).rows[0].n;
  expect(n).toBe(1);
});

test("non-admin cannot read audit logs", async () => {
  const owner = await createUser(c, { role: "owner" });
  const rows = await as(c, owner, async () => (await c.query("select * from public.audit_logs")).rows);
  expect(rows).toEqual([]);
});

test("anon can submit inquiry but not read inquiries", async () => {
  await as(c, null, () => c.query("insert into public.inquiries (name, phone, message) values ('زائر', '0500000000', 'كم سعر الاشتراك؟')"));
  const rows = await as(c, null, async () => (await c.query("select * from public.inquiries")).rows);
  expect(rows).toEqual([]);
});

test("user reads only own notifications and may only mark them read", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const { rows } = await c.query(
    "insert into public.notifications (user_id, type, channel, payload) values ($1, 'booking_new', 'in_app', '{}') returning id",
    [a],
  );
  const seenByB = await as(c, b, async () => (await c.query("select id from public.notifications")).rows);
  expect(seenByB).toEqual([]);
  await as(c, a, () => c.query("update public.notifications set read_at = now() where id = $1", [rows[0].id]));
  await expectError(as(c, a, () => c.query("update public.notifications set type = 'x' where id = $1", [rows[0].id])), "OWNER_FORBIDDEN_FIELD");
});

test("plans priced 15000 and 20000", async () => {
  const { rows } = await c.query("select key, price_monthly::int p, features from public.plans where audience = 'owner' order by p");
  expect(rows.map((r) => [r.key, r.p, r.features.services_marketplace])).toEqual([
    ["basic", 15000, false],
    ["premium", 20000, true],
  ]);
});

test("owner cannot edit plans or own subscription", async () => {
  const owner = await createUser(c, { role: "owner" });
  const plan = (await c.query("select id from public.plans where key = 'premium'")).rows[0].id;
  await expectDenied(
    as(c, owner, () =>
      c.query("insert into public.subscriptions (user_id, plan_id, status, current_period_end) values ($1, $2, 'active', now() + interval '1 year')", [owner, plan]),
    ),
  );
  const r = await as(c, owner, () => c.query("update public.plans set price_monthly = 1"));
  expect(r.rowCount).toBe(0);
});

test("owner reads own subscription only", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const plan = (await c.query("select id from public.plans where key = 'basic'")).rows[0].id;
  await c.query("insert into public.subscriptions (user_id, plan_id, status, current_period_end) values ($1, $2, 'active', now() + interval '30 days')", [a, plan]);
  const rows = await as(c, b, async () => (await c.query("select * from public.subscriptions where user_id = $1", [a])).rows);
  expect(rows).toEqual([]);
});
