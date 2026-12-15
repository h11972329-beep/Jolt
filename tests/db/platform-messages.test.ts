import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const newAdmin = async () => { const a = await createUser(c, { role: "owner" }); await makeAdmin(c, a); return a; };
const send = (admin: string, audience: string, user: string | null, title = "صيانة مجدولة", body = "يتوقف الموقع ساعة الليلة.") =>
  q(admin, "select public.admin_send_message($1, $2, $3, $4) r", [audience, user, title, body]).then((r) => r[0].r as { id: string; recipients: number });
const got = async (user: string, id: string) =>
  (await c.query("select channel, payload from public.notifications where user_id = $1 and type = 'platform_message' and payload->>'message_id' = $2", [user, id])).rows;

test("audiences reach the right active accounts, never admins or suspended ones; recipients see it in their bell", async () => {
  const admin = await newAdmin();
  const owner = await createUser(c, { role: "owner" });
  const supplier = await createUser(c, { role: "supplier" });
  const provider = await createUser(c, { role: "provider" });
  const away = await createUser(c, { role: "owner" });
  await c.query("update public.users set status = 'suspended' where id = $1", [away]);

  const toOwners = await send(admin, "owners", null);
  expect(await got(owner, toOwners.id)).toEqual([{ channel: "in_app", payload: { title: "صيانة مجدولة", body: "يتوقف الموقع ساعة الليلة.", message_id: toOwners.id } }]);
  expect(await got(supplier, toOwners.id)).toHaveLength(0);
  expect(await got(away, toOwners.id)).toHaveLength(0);
  expect(await got(admin, toOwners.id)).toHaveLength(0);
  const owners = (await c.query(`select count(*)::int n from public.users u where u.status = 'active'
    and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'owner')
    and not exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = 'super_admin')`)).rows[0].n;
  expect(toOwners.recipients).toBe(owners);

  const toAll = await send(admin, "all", null);
  for (const u of [owner, supplier, provider]) expect(await got(u, toAll.id)).toHaveLength(1);
  expect(await got(admin, toAll.id)).toHaveLength(0);
  const toSuppliers = await send(admin, "suppliers", null);
  expect(await got(supplier, toSuppliers.id)).toHaveLength(1);
  expect(await got(provider, toSuppliers.id)).toHaveLength(0);
  const toProviders = await send(admin, "providers", null);
  expect(await got(provider, toProviders.id)).toHaveLength(1);
  const toOne = await send(admin, "user", supplier, "مرحباً", "تم اعتماد حسابك كمورد رسمي.");
  expect(toOne.recipients).toBe(1);
  expect(await got(supplier, toOne.id)).toHaveLength(1);
  expect((await q(owner, "select count(*)::int n from public.notifications where payload->>'message_id' = $1", [toOwners.id]))[0].n).toBe(1);

  const log = (await q(admin, "select r from public.admin_messages() r")).map((x) => x.r as { id: string; audience: string; target: string | null });
  expect(log.find((m) => m.id === toOne.id)).toMatchObject({ audience: "user", target: "مستخدم تجريبي" });
  const found = (await q(admin, "select r from public.admin_find_accounts($1) r", [supplier.slice(0, 8)])).map((x) => x.r as { id: string; roles: string[] });
  expect(found.find((f) => f.id === supplier)?.roles).toEqual(["supplier"]);
});

test("validation, admin-only reads and writes, no anon", async () => {
  const admin = await newAdmin();
  const owner = await createUser(c, { role: "owner" });
  await expectError(send(admin, "owners", null, "ab"), "MESSAGE_INVALID");
  await expectError(send(admin, "owners", null, "عنوان", "x".repeat(1001)), "MESSAGE_INVALID");
  await expectError(send(admin, "user", null), "MESSAGE_INVALID");
  await expectError(send(admin, "owners", owner), "MESSAGE_INVALID");
  await expectError(send(admin, "everyone", null), "MESSAGE_INVALID");
  await expectError(send(admin, "user", "00000000-0000-0000-0000-000000000000"), "NOT_FOUND");
  await expectError(send(owner, "all", null), "ADMIN_ONLY");
  expect(await q(owner, "select r from public.admin_messages() r")).toHaveLength(0);
  expect(await q(owner, "select r from public.admin_growth() r")).toHaveLength(0);
  expect(await q(owner, "select r from public.admin_find_accounts('مستخدم') r")).toHaveLength(0);
  expect(await q(owner, "select id from public.platform_messages")).toHaveLength(0);
  await expectDenied(q(null, "select public.admin_send_message('all', null, 'عنوان', 'نص الرسالة')"));
  await expectDenied(q(null, "select public.admin_growth()"));
});

test("growth: 12 months oldest first, this month counts new accounts and real money only", async () => {
  const admin = await newAdmin();
  const rows = async () => (await q(admin, "select r from public.admin_growth() r")).map((x) => x.r as Record<string, number | string>);
  const before = await rows();
  expect(before).toHaveLength(12);
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  expect(before.at(-1)!.month).toBe(month);
  expect(before[0].month < before[11].month).toBe(true);
  await createUser(c, { role: "supplier" });
  const txn = (await c.query("select gen_random_uuid() id")).rows[0].id;
  await c.query("insert into public.ledger_entries (txn_id, account, amount, is_test) values ($1, 'platform', 700, false), ($1, 'gateway', -700, false), ($1, 'platform', 900, true), ($1, 'gateway', -900, true)", [txn]);
  const after = (await rows()).at(-1)!;
  expect(Number(after.suppliers)).toBe(Number(before.at(-1)!.suppliers) + 1);
  expect(Number(after.share)).toBe(Number(before.at(-1)!.share) + 700);
});
