import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { completeProperty } from "./fixtures";

let c: pg.Client;
let riyadh: number;
beforeAll(async () => {
  c = await db();
  riyadh = (await c.query("select id from public.cities where name_ar = 'الرياض'")).rows[0].id;
});
afterAll(async () => c?.end());

let n = 0;
async function createProperty(owner: string, extra: Record<string, unknown> = {}): Promise<string> {
  const slug = `chalet-${Date.now()}-${n++}`;
  const { rows } = await as(c, owner, () =>
    c.query("insert into public.properties (owner_id, slug, name, city_id) values ($1, $2, 'شاليه', $3) returning id", [owner, slug, riyadh]),
  );
  if (Object.keys(extra).length) {
    const sets = Object.keys(extra).map((k, i) => `${k} = $${i + 2}`).join(", ");
    await c.query(`update public.properties set ${sets} where id = $1`, [rows[0].id, ...Object.values(extra)]);
  }
  return rows[0].id;
}

test("seeds cities and amenities", async () => {
  expect((await c.query("select count(*)::int n from public.cities")).rows[0].n).toBeGreaterThanOrEqual(10);
  expect((await c.query("select count(*)::int n from public.amenities")).rows[0].n).toBeGreaterThanOrEqual(15);
});

test("owner B cannot read owner A draft property", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const pid = await createProperty(a);
  const rows = await as(c, b, async () => (await c.query("select id from public.properties where id = $1", [pid])).rows);
  expect(rows).toEqual([]);
});

test("owner B cannot modify owner A property", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const pid = await createProperty(a);
  const r = await as(c, b, () => c.query("update public.properties set name = 'x' where id = $1", [pid]));
  expect(r.rowCount).toBe(0);
});

test("anon reads active property but not draft", async () => {
  const a = await createUser(c, { role: "owner" });
  const draft = await createProperty(a);
  const active = await createProperty(a, { status: "active" });
  const ids = await as(c, null, async () =>
    (await c.query("select id from public.properties where id = any($1)", [[draft, active]])).rows.map((r) => r.id),
  );
  expect(ids).toEqual([active]);
});

test("owner cannot enable bookings on own property", async () => {
  const a = await createUser(c, { role: "owner" });
  const pid = await createProperty(a);
  await expectError(as(c, a, () => c.query("update public.properties set bookings_enabled = true where id = $1", [pid])), "ADMIN_ONLY_FIELD");
});

test("owner cannot self-activate a property", async () => {
  const a = await createUser(c, { role: "owner" });
  const pid = await createProperty(a);
  await expectError(as(c, a, () => c.query("update public.properties set status = 'active' where id = $1", [pid])), "ADMIN_ONLY_FIELD");
});

test("owner may submit a complete property for review", async () => {
  const a = await createUser(c, { role: "owner" });
  const pid = await completeProperty(c, a);
  await as(c, a, () => c.query("update public.properties set status = 'pending_review' where id = $1", [pid]));
});

test("admin can enable bookings", async () => {
  const a = await createUser(c, { role: "owner" });
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  const pid = await createProperty(a);
  await as(c, admin, () => c.query("update public.properties set bookings_enabled = true, status = 'active' where id = $1", [pid]));
  expect((await c.query("select bookings_enabled from public.properties where id = $1", [pid])).rows[0].bookings_enabled).toBe(true);
});

test("slug rejects uppercase, spaces and too-short values", async () => {
  const a = await createUser(c, { role: "owner" });
  for (const bad of ["Chalet", "my chalet", "ab", "-x-"]) {
    await expectError(
      as(c, a, () => c.query("insert into public.properties (owner_id, slug, name, city_id) values ($1, $2, 'x', $3)", [a, bad, riyadh])),
      "23514",
    );
  }
});

test("owner cannot create property for someone else", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  await expectDenied(
    as(c, a, () => c.query("insert into public.properties (owner_id, slug, name, city_id) values ($1, $2, 'x', $3)", [b, `s-${Date.now()}`, riyadh])),
  );
});

test("removing a property cascades its images", async () => {
  const a = await createUser(c, { role: "owner" });
  const pid = await createProperty(a);
  await as(c, a, () => c.query("insert into public.property_images (property_id, path) values ($1, 'p/1.jpg')", [pid]));
  await as(c, a, () => c.query("delete from public.properties where id = $1", [pid]));
  expect((await c.query("select count(*)::int n from public.property_images where property_id = $1", [pid])).rows[0].n).toBe(0);
});

test("owner B cannot add images to owner A property", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const pid = await createProperty(a);
  await expectDenied(as(c, b, () => c.query("insert into public.property_images (property_id, path) values ($1, 'x.jpg')", [pid])));
});

test("availability is never public", async () => {
  const a = await createUser(c, { role: "owner" });
  const pid = await createProperty(a, { status: "active" });
  await as(c, a, () => c.query("insert into public.availability (property_id, date, reason) values ($1, '2027-01-01', 'صيانة')", [pid]));
  const rows = await as(c, null, async () => (await c.query("select * from public.availability where property_id = $1", [pid])).rows);
  expect(rows).toEqual([]);
});

test("only one cover image per property", async () => {
  const a = await createUser(c, { role: "owner" });
  const pid = await createProperty(a);
  await as(c, a, () => c.query("insert into public.property_images (property_id, path, is_cover) values ($1, 'a.jpg', true)", [pid]));
  await expectError(
    as(c, a, () => c.query("insert into public.property_images (property_id, path, is_cover) values ($1, 'b.jpg', true)", [pid])),
    "23505",
  );
});
