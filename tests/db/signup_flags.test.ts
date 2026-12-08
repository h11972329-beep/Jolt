import type pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createUser, db } from "./helpers";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

async function withFlag(key: string, enabled: boolean, fn: () => Promise<void>) {
  const { rows } = await c.query("select enabled from public.feature_flags where key = $1", [key]);
  const before = rows[0]?.enabled ?? false;
  await c.query("update public.feature_flags set enabled = $2 where key = $1", [key, enabled]);
  try { await fn(); } finally {
    await c.query("update public.feature_flags set enabled = $2 where key = $1", [key, before]);
  }
}

async function expectClosed(meta: Record<string, unknown>) {
  const id = randomUUID();
  await expect(
    c.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, `${id}@test.local`, meta]),
  ).rejects.toThrow(/SIGNUP_CLOSED/);
  const u = await c.query("select 1 from public.users where id = $1", [id]);
  expect(u.rowCount).toBe(0);
  const a = await c.query("select 1 from auth.users where id = $1", [id]);
  expect(a.rowCount).toBe(0);
}

test("owner signup refused when owner_signup is off", async () => {
  await withFlag("owner_signup", false, () => expectClosed({ role: "owner" }));
});

test("provider signup refused when provider_signup is off", async () => {
  await withFlag("provider_signup", false, () => expectClosed({ role: "provider" }));
});

test("signup allowed when flag on", async () => {
  await withFlag("provider_signup", true, async () => {
    const id = await createUser(c, { role: "provider" });
    const r = await c.query(
      "select r.key from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = $1", [id]);
    expect(r.rows.map((x) => x.key)).toEqual(["provider"]);
  });
});

test("missing role defaults to owner and obeys owner_signup", async () => {
  await withFlag("provider_signup", true, () =>
    withFlag("owner_signup", false, () => expectClosed({ full_name: "بلا دور" })));
});

test("closing owner signup does not block provider signup", async () => {
  await withFlag("provider_signup", true, () =>
    withFlag("owner_signup", false, async () => {
      await createUser(c, { role: "provider" });
    }));
});
