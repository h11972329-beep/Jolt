import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError, makeAdmin } from "./helpers";
import { completeProperty, insertBooking } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
});
afterAll(async () => c?.end());

const call = (who: string, sql: string, args: unknown[]) => as(c, who, () => c.query(sql, args));
const reviewProp = (who: string, id: string, decision: string, note: string | null = null) =>
  call(who, "select public.admin_review_property($1, $2, $3)", [id, decision, note]);
const prop = async (id: string) =>
  (await c.query("select status::text, license_approved_at, bookings_enabled, review_note from public.properties where id = $1", [id])).rows[0];

async function pendingProperty() {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await c.query("update public.properties set status = 'pending_review' where id = $1", [id]);
  return { owner, id };
}

test("approve makes a pending property active with an approved licence", async () => {
  const { owner, id } = await pendingProperty();
  await reviewProp(admin, id, "approve");
  const p = await prop(id);
  expect(p.status).toBe("active");
  expect(p.license_approved_at).not.toBeNull();
  expect(p.bookings_enabled).toBe(false);
  const n = await c.query("select payload from public.notifications where user_id = $1 and type = 'property_approve'", [owner]);
  expect(n.rows[0].payload.property_id).toBe(id);
});

test("return needs a note and sends the property back to draft", async () => {
  const { id } = await pendingProperty();
  await expectError(reviewProp(admin, id, "return", ""), "NOTE_REQUIRED");
  await reviewProp(admin, id, "return", "أكمل الصور");
  const p = await prop(id);
  expect(p.status).toBe("draft");
  expect(p.review_note).toBe("أكمل الصور");
});

test("bookings cannot open before the licence is approved", async () => {
  const { owner, id } = await pendingProperty();
  await expectError(call(admin, "select public.admin_set_property_bookings($1, true)", [id]), "LICENSE_NOT_APPROVED");
  await reviewProp(admin, id, "approve");
  await call(admin, "select public.admin_set_property_bookings($1, true)", [id]);
  expect((await prop(id)).bookings_enabled).toBe(true);
  const n = await c.query("select 1 from public.notifications where user_id = $1 and type = 'property_bookings_on'", [owner]);
  expect(n.rowCount).toBe(1);
});

test("suspend closes bookings, keeps confirmed", async () => {
  const { id } = await pendingProperty();
  await reviewProp(admin, id, "approve");
  await call(admin, "select public.admin_set_property_bookings($1, true)", [id]);
  const b = await insertBooking(c, id, "2027-03-01", "2027-03-03", "confirmed");
  await expectError(reviewProp(admin, id, "suspend", null), "NOTE_REQUIRED");
  await reviewProp(admin, id, "suspend", "شكاوى متكررة");
  const p = await prop(id);
  expect(p.status).toBe("suspended");
  expect(p.bookings_enabled).toBe(false);
  expect((await c.query("select status::text from public.bookings where id = $1", [b.id])).rows[0].status).toBe("confirmed");
  await expectError(call(admin, "select public.admin_set_property_bookings($1, true)", [id]), "LICENSE_NOT_APPROVED");
  await reviewProp(admin, id, "reinstate");
  expect((await prop(id)).status).toBe("active");
  await expectError(reviewProp(admin, id, "approve"), "BAD_TRANSITION");
});

test("refuses a non-admin", async () => {
  const { owner, id } = await pendingProperty();
  const other = await createUser(c, { role: "owner" });
  await expectError(reviewProp(owner, id, "approve"), "NOT_FOUND");
  await expectError(call(owner, "select public.admin_set_property_bookings($1, true)", [id]), "NOT_FOUND");
  await expectError(call(owner, "select public.admin_set_user_status($1, 'suspended', 'سبب كاف')", [other]), "NOT_FOUND");
  await expectError(call(owner, "select public.admin_set_flag('stay_bookings', true)", []), "NOT_FOUND");
  expect((await prop(id)).status).toBe("pending_review");
});

test("admin cannot suspend themself or another admin", async () => {
  const other = await createUser(c, { role: "owner" });
  await makeAdmin(c, other);
  await expectError(call(admin, "select public.admin_set_user_status($1, 'suspended', 'سبب كاف')", [admin]), "CANNOT_SUSPEND_SELF");
  await expectError(call(admin, "select public.admin_set_user_status($1, 'suspended', 'سبب كاف')", [other]), "PROTECTED_USER");
});

test("suspending a user needs a note and is audited", async () => {
  const u = await createUser(c, { role: "provider" });
  await expectError(call(admin, "select public.admin_set_user_status($1, 'suspended', '')", [u]), "NOTE_REQUIRED");
  await call(admin, "select public.admin_set_user_status($1, 'suspended', 'مخالفة الشروط')", [u]);
  expect((await c.query("select status from public.users where id = $1", [u])).rows[0].status).toBe("suspended");
  const a = await c.query("select actor_id, before->>'status' b, after->>'status' a from public.audit_logs where entity = 'users' and entity_id = $1 and action = 'UPDATE' order by id desc limit 1", [u]);
  expect(a.rows[0]).toMatchObject({ actor_id: admin, b: "active", a: "suspended" });
  const n = await c.query("select payload from public.notifications where user_id = $1 and type = 'account_suspended'", [u]);
  expect(n.rows[0].payload.note).toBe("مخالفة الشروط");
  await call(admin, "select public.admin_set_user_status($1, 'active', null)", [u]);
  expect((await c.query("select status from public.users where id = $1", [u])).rows[0].status).toBe("active");
});

test("admin_set_flag records who changed it", async () => {
  const before = (await c.query("select enabled from public.feature_flags where key = 'provider_signup'")).rows[0].enabled;
  await call(admin, "select public.admin_set_flag('provider_signup', $1)", [!before]);
  const f = (await c.query("select enabled, updated_by from public.feature_flags where key = 'provider_signup'")).rows[0];
  expect(f).toMatchObject({ enabled: !before, updated_by: admin });
  const a = await c.query("select actor_id from public.audit_logs where entity = 'feature_flags' and entity_id = 'provider_signup' order by id desc limit 1");
  expect(a.rows[0].actor_id).toBe(admin);
  await expectError(call(admin, "select public.admin_set_flag('no_such_flag', true)", []), "NOT_FOUND");
  await call(admin, "select public.admin_set_flag('provider_signup', $1)", [before]);
});
