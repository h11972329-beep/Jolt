import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { createProperty } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const SLOTS = [
  "category.beverage_carts", "category.entertainment", "category.events", "category.sweets_machines",
  "home.cta", "home.gallery.1", "home.gallery.2", "home.gallery.3", "home.hero", "home.income", "home.steps",
  "providers.hero",
];

test("seeded slots exist", async () => {
  const { rows } = await c.query("select slot from public.site_media order by slot");
  expect(rows.map((r) => r.slot)).toEqual(SLOTS);
});

test("anon reads site_media", async () => {
  const r = await as(c, null, () => c.query("select slot, path, alt from public.site_media"));
  expect(r.rowCount).toBe(12);
});

test("owner cannot update site_media", async () => {
  const owner = await createUser(c, { role: "owner" });
  const r = await as(c, owner, () => c.query("update public.site_media set path = 'x.webp' where slot = 'home.hero'"));
  expect(r.rowCount).toBe(0);
});

test("admin updates site_media path and it is audited", async () => {
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  const r = await as(c, admin, () => c.query("update public.site_media set path = 'hero/new.webp' where slot = 'home.gallery.3'"));
  expect(r.rowCount).toBe(1);
  const a = await c.query("select 1 from public.audit_logs where entity = 'site_media' and actor_id = $1", [admin]);
  expect(a.rowCount).toBe(1);
  await c.query("update public.site_media set path = null where slot = 'home.gallery.3'");
});

test("anon cannot upload to site-media", async () => {
  await expectDenied(as(c, null, () => c.query("insert into storage.objects (bucket_id, name) values ('site-media', 'a.webp')")));
});

test("admin can upload to site-media", async () => {
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  const r = await as(c, admin, () => c.query("insert into storage.objects (bucket_id, name) values ('site-media', 'home/a.webp')"));
  expect(r.rowCount).toBe(1);
});

test("owner uploads into own property folder", async () => {
  const owner = await createUser(c, { role: "owner" });
  const p = await createProperty(c, owner);
  const r = await as(c, owner, () =>
    c.query("insert into storage.objects (bucket_id, name) values ('property-images', $1)", [`${p}/a.webp`]));
  expect(r.rowCount).toBe(1);
});

test("owner cannot upload into another owner's property folder", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const pb = await createProperty(c, b);
  await expectDenied(as(c, a, () =>
    c.query("insert into storage.objects (bucket_id, name) values ('property-images', $1)", [`${pb}/a.webp`])));
  await expectDenied(as(c, a, () =>
    c.query("insert into storage.objects (bucket_id, name) values ('property-images', 'not-a-uuid/a.webp')")));
});

test("anon cannot list bucket objects (public URLs need no SELECT)", async () => {
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  await as(c, admin, () => c.query("insert into storage.objects (bucket_id, name) values ('site-media', 'home/listed.webp')"));
  const r = await as(c, null, () => c.query("select count(*)::int n from storage.objects"));
  expect(r.rows[0].n).toBe(0);
});

test("owner sees only own property objects", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const pa = await createProperty(c, a);
  const pb = await createProperty(c, b);
  await as(c, a, () => c.query("insert into storage.objects (bucket_id, name) values ('property-images', $1)", [`${pa}/a.webp`]));
  await as(c, b, () => c.query("insert into storage.objects (bucket_id, name) values ('property-images', $1)", [`${pb}/b.webp`]));
  const r = await as(c, a, () => c.query("select name from storage.objects where bucket_id = 'property-images' and name like $1 or name like $2", [`${pa}/%`, `${pb}/%`]));
  expect(r.rows.map((x) => x.name)).toEqual([`${pa}/a.webp`]);
});

test("owner cannot write site-media or nested property paths; anon cannot write property-images", async () => {
  const owner = await createUser(c, { role: "owner" });
  const p = await createProperty(c, owner);
  await expectDenied(as(c, owner, () => c.query("insert into storage.objects (bucket_id, name) values ('site-media', 'x.webp')")));
  await expectDenied(as(c, owner, () => c.query("insert into storage.objects (bucket_id, name) values ('property-images', $1)", [`${p}/sub/a.webp`])));
  await expectDenied(as(c, null, () => c.query("insert into storage.objects (bucket_id, name) values ('property-images', $1)", [`${p}/a.webp`])));
});

test("buckets accept only images up to 5 MB", async () => {
  const { rows } = await c.query("select id, file_size_limit, allowed_mime_types from storage.buckets where id in ('site-media','property-images') order by id");
  expect(rows).toHaveLength(2);
  for (const r of rows) {
    expect(Number(r.file_size_limit)).toBe(5 * 1024 * 1024);
    expect([...r.allowed_mime_types].sort()).toEqual(["image/avif", "image/jpeg", "image/png", "image/webp"]);
  }
});

test("inquiry phone and email lengths are bounded even outside the form", async () => {
  const base = { name: "س", message: "م" };
  await expectError(as(c, null, () => c.query("insert into public.inquiries (name, message, phone) values ($1, $2, $3)", [base.name, base.message, "0".repeat(21)])), "23514");
  await expectError(as(c, null, () => c.query("insert into public.inquiries (name, message, email) values ($1, $2, $3)", [base.name, base.message, "a".repeat(250) + "@b.co"])), "23514");
});
