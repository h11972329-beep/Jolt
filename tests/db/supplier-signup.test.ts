import type pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createUser, db } from "./helpers";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c.query("update public.feature_flags set enabled = true where key in ('supplier_signup', 'supplier_product_prereview')");
  await c?.end();
});

const rolesOf = async (id: string) =>
  (await c.query("select r.key from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = $1", [id])).rows.map((x) => x.key);

test("the supplier role exists with its Arabic name", async () => {
  const { rows } = await c.query("select name from public.roles where key = 'supplier'");
  expect(rows[0]?.name).toBe("مورد");
});

test("signup with role supplier grants only the supplier role", async () => {
  const id = await createUser(c, { role: "supplier" });
  expect(await rolesOf(id)).toEqual(["supplier"]);
});

test("supplier signup is refused when supplier_signup is off, without touching provider signup", async () => {
  await c.query("update public.feature_flags set enabled = false where key = 'supplier_signup'");
  try {
    const id = randomUUID();
    await expect(c.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)",
      [id, `${id}@test.local`, { role: "supplier" }])).rejects.toThrow(/SIGNUP_CLOSED/);
    expect((await c.query("select 1 from public.users where id = $1", [id])).rowCount).toBe(0);
    const p = await createUser(c, { role: "provider" });
    expect(await rolesOf(p)).toEqual(["provider"]);
  } finally {
    await c.query("update public.feature_flags set enabled = true where key = 'supplier_signup'");
  }
});

test("super_admin cannot be requested at signup", async () => {
  const id = await createUser(c, { role: "owner", meta: { role: "super_admin" } });
  expect(await rolesOf(id)).toEqual(["owner"]);
});
