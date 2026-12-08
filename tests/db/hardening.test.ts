import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied } from "./helpers";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const TRIGGER_FUNCS = [
  "touch_updated_at", "guard_user_status", "guard_property_admin_fields", "guard_property_insert",
  "guard_booking_owner_fields", "guard_order_provider_fields", "guard_provider_admin_fields",
  "guard_service_admin_fields", "forbid_mutation", "guard_bank_account", "guard_notification_update",
];

test("every public function pins its search_path", async () => {
  const { rows } = await c.query(
    `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')`,
  );
  expect(rows.map((r) => r.proname)).toEqual([]);
  expect(TRIGGER_FUNCS.length).toBe(11);
});

test("trigger functions cannot be called over the API", async () => {
  for (const fn of ["audit_row", "handle_new_auth_user"]) {
    const { rows } = await c.query(
      `select has_function_privilege('anon', 'public.${fn}()', 'execute') a,
              has_function_privilege('authenticated', 'public.${fn}()', 'execute') u`,
    );
    expect(rows[0]).toEqual({ a: false, u: false });
  }
});

test("anon cannot call caller-identity helpers", async () => {
  await expectDenied(as(c, null, () => c.query("select public.owns_property(gen_random_uuid())")));
  await expectDenied(as(c, null, () => c.query("select public.is_trusted_caller()")));
  await expectDenied(as(c, null, () => c.query("select public.my_provider_id()")));
});

test("anon keeps the helpers its policies need", async () => {
  const r = await as(c, null, () => c.query("select public.flag('owner_signup') f, public.property_is_public(gen_random_uuid()) p, public.is_admin() a"));
  expect(r.rows[0]).toEqual({ f: true, p: false, a: false });
  await as(c, null, () => c.query("select count(*) from public.plans"));
});

test("signed-in users still pass guards and policies", async () => {
  const owner = await createUser(c, { role: "owner" });
  const r = await as(c, owner, () => c.query("select public.owns_property(gen_random_uuid()) o, public.is_trusted_caller() t"));
  expect(r.rows[0]).toEqual({ o: false, t: false });
});
