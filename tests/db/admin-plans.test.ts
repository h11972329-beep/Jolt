import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { activeTrial } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const newAdmin = async () => { const a = await createUser(c, { role: "owner" }); await makeAdmin(c, a); return a; };
const save = (user: string, args: unknown[]) =>
  q(user, "select public.admin_save_plan($1, $2, $3, $4, $5, $6, $7) k", args).then((r) => r[0].k as string);

test("an admin adds a plan, edits it and switches it off; owners then stop seeing it", async () => {
  const admin = await newAdmin();
  const owner = await createUser(c, { role: "owner" });
  const name = `ذهبية ${Date.now() % 100000}`;
  const key = await save(admin, [null, name, "كل شيء", 25000, true, true, true]);
  expect(key).toMatch(/^plan-[0-9a-f]{8}$/);
  const row = (await c.query("select * from public.plans where key = $1", [key])).rows[0];
  expect(row).toMatchObject({ name, description: "كل شيء", audience: "owner", active: true });
  expect(Number(row.price_monthly)).toBe(25000);
  expect(row.features).toEqual({ services_marketplace: true, partner_pricing: true });
  expect((await q(owner, "select key from public.plans where key = $1", [key])).length).toBe(1);

  await save(admin, [key, name, "", 30000, false, true, false]);
  const edited = (await c.query("select * from public.plans where key = $1", [key])).rows[0];
  expect(edited).toMatchObject({ description: null, active: false });
  expect(Number(edited.price_monthly)).toBe(30000);
  expect(edited.features).toEqual({ services_marketplace: false, partner_pricing: true });
  expect((await q(owner, "select key from public.plans where key = $1", [key])).length).toBe(0);
  const listed = (await q(admin, "select r from public.admin_plans() r")).map((x) => x.r as { key: string; active: boolean });
  expect(listed.find((p) => p.key === key)).toMatchObject({ active: false });
  await c.query("delete from public.plans where key = $1", [key]);
});

test("subscriber counts, validation, admin-only and no anon", async () => {
  const admin = await newAdmin();
  const owner = await createUser(c, { role: "owner" });
  const count = async () => ((await q(admin, "select r from public.admin_plans() r")).map((x) => x.r as { key: string; subscribers: number })
    .find((p) => p.key === "premium")!.subscribers);
  const before = await count();
  await activeTrial(c, owner);
  expect(await count()).toBe(before + 1);
  await expectError(save(admin, [null, "ب", null, 25000, false, false, true]), "PLAN_INVALID");
  await expectError(save(admin, [null, "مجانية", null, 0, false, false, true]), "PLAN_INVALID");
  await expectError(save(admin, [null, "الأساسية", null, 15000, false, false, true]), "PLAN_EXISTS");
  await expectError(save(admin, ["nope", "شيء", null, 15000, false, false, true]), "NOT_FOUND");
  await expectError(save(owner, [null, "باقة المالك", null, 15000, false, false, true]), "ADMIN_ONLY");
  expect((await q(owner, "select r from public.admin_plans() r")).length).toBe(0);
  await expectDenied(q(null, "select public.admin_save_plan(null, 'x', null, 100, false, false, true)"));
  await expectDenied(q(null, "select public.admin_plans()"));
});
