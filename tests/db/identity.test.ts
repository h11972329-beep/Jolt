import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, makeAdmin } from "./helpers";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

test("signup creates a profile with the requested role", async () => {
  const id = await createUser(c, { role: "provider", meta: { full_name: "مزود" } });
  const { rows } = await c.query(
    "select u.full_name, r.key from public.users u join public.user_roles ur on ur.user_id = u.id join public.roles r on r.id = ur.role_id where u.id = $1",
    [id],
  );
  expect(rows).toEqual([{ full_name: "مزود", key: "provider" }]);
});

test("user sees only own profile", async () => {
  const a = await createUser(c, { role: "owner" });
  await createUser(c, { role: "owner" });
  const rows = await as(c, a, async () => (await c.query("select id from public.users")).rows);
  expect(rows).toEqual([{ id: a }]);
});

test("admin sees all profiles", async () => {
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  await createUser(c, { role: "owner" });
  const n = await as(c, admin, async () => (await c.query("select count(*)::int n from public.users")).rows[0].n);
  expect(n).toBeGreaterThanOrEqual(2);
});

test("signup metadata cannot grant super_admin", async () => {
  const id = await createUser(c, { role: "owner", meta: { role: "super_admin" } });
  const r = await as(c, id, async () => (await c.query("select public.has_role('super_admin') a, public.has_role('owner') o")).rows[0]);
  expect(r).toEqual({ a: false, o: true });
});

test("user cannot suspend self", async () => {
  const id = await createUser(c, { role: "owner" });
  await expect(as(c, id, () => c.query("update public.users set status = 'suspended' where id = $1", [id]))).rejects.toThrow(/STATUS_ADMIN_ONLY/);
});

test("user can update own name", async () => {
  const id = await createUser(c, { role: "owner" });
  await as(c, id, () => c.query("update public.users set full_name = 'جديد' where id = $1", [id]));
  const { rows } = await c.query("select full_name from public.users where id = $1", [id]);
  expect(rows[0].full_name).toBe("جديد");
});

test("user cannot grant self roles", async () => {
  const id = await createUser(c, { role: "owner" });
  await expectDenied(
    as(c, id, () => c.query("insert into public.user_roles (user_id, role_id) select $1, id from public.roles where key='super_admin'", [id])),
  );
});

test("anon sees no users", async () => {
  await createUser(c, { role: "owner" });
  const rows = await as(c, null, async () => (await c.query("select id from public.users")).rows);
  expect(rows).toEqual([]);
});

test("migrations install required extensions in the extensions schema", async () => {
  const { rows } = await c.query(
    "select extname, extnamespace::regnamespace::text schema from pg_extension where extname in ('citext','btree_gist','pgcrypto') order by extname",
  );
  expect(rows).toEqual([
    { extname: "btree_gist", schema: "extensions" },
    { extname: "citext", schema: "extensions" },
    { extname: "pgcrypto", schema: "extensions" },
  ]);
});
