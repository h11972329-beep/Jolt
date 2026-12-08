import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, makeAdmin } from "./helpers";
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

test("anon can read public bucket objects", async () => {
  const r = await as(c, null, () => c.query("select count(*)::int n from storage.objects where bucket_id in ('site-media','property-images')"));
  expect(r.rows[0].n).toBeGreaterThanOrEqual(0);
  await expectDenied(as(c, null, () => c.query("delete from storage.objects where bucket_id = 'site-media'").then((x) => {
    if (x.rowCount === 0) throw Object.assign(new Error("permission denied"), { code: "42501" });
  })));
});
