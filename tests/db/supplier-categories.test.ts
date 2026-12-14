import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { approvedSupplier } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
});
afterAll(async () => {
  await asService(c, () => c.query("delete from public.supplier_categories where slug like 'cat-%'"));
  await c?.end();
});

const save = (user: string, id: number | null, name: string, sort = 500, active = true) =>
  as(c, user, async () => (await c.query("select public.admin_save_category($1, $2, $3, $4) id", [id, name, sort, active])).rows[0].id as number);

test("only an admin can save a category", async () => {
  const owner = await createUser(c, { role: "owner" });
  const s = await approvedSupplier(c);
  await expectDenied(save(owner, null, "فئة جديدة"));
  await expectDenied(save(s.user, null, "فئة جديدة"));
  await expectDenied(as(c, s.user, () => c.query("insert into public.supplier_categories (name, slug) values ('x x', 'xx')")));
});

test("the admin adds, renames, reorders and hides a category", async () => {
  const id = await save(admin, null, "  الإضاءة  ", 15);
  let row = (await as(c, admin, () => c.query("select name, slug, sort_order, active from public.supplier_categories where id = $1", [id]))).rows[0];
  expect(row).toEqual({ name: "الإضاءة", slug: `cat-${id}`, sort_order: 15, active: true });
  expect(await save(admin, id, "الإضاءة والزينة", 5, false)).toBe(id);
  row = (await as(c, admin, () => c.query("select name, slug, sort_order, active from public.supplier_categories where id = $1", [id]))).rows[0];
  expect(row).toEqual({ name: "الإضاءة والزينة", slug: `cat-${id}`, sort_order: 5, active: false });
  const s = await approvedSupplier(c);
  const seen = (await as(c, s.user, () => c.query("select id from public.supplier_categories where id = $1", [id]))).rows;
  expect(seen).toEqual([]);
});

test("a duplicate or bad name is refused", async () => {
  await expectError(save(admin, null, "الأثاث والجلسات"), "NAME_TAKEN");
  await expectError(save(admin, null, "x"), "NAME_INVALID");
  await expectError(save(admin, 999999, "غير موجود"), "NOT_FOUND");
});

test("admin decisions on suppliers are audited", async () => {
  const s = await approvedSupplier(c);
  const rows = (await as(c, admin, () => c.query("select action from public.audit_logs where entity = 'suppliers' and entity_id = $1", [s.supplierId]))).rows;
  expect(rows.length).toBeGreaterThan(0);
});
