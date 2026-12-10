import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectError } from "./helpers";
import { premiumOwnerWithEnabledService, type Market } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  await c?.end();
});

let n = 0;
const phone = () => `05${String(Date.now() % 1e6).padStart(6, "0")}${String(n++ % 100).padStart(2, "0")}`;

async function order(m: Market): Promise<string> {
  const p = phone();
  await asService(c, () => c.query("select public.request_otp($1)", [p]));
  const code = (await c.query("select payload->>'code' code from public.notifications where phone = $1 and type = 'otp' order by created_at desc limit 1", [p])).rows[0].code;
  const { rows } = await as(c, null, () => c.query("select * from public.create_service_order_qr($1, $2, $3, 'cash', 'سارة', $4, $5, null)",
    [m.prop, m.serviceId, new Date(Date.now() + 3600e3).toISOString(), p, code]));
  return (await c.query("select id from public.service_orders where tracking_token = $1", [rows[0].tracking_token])).rows[0].id;
}
const act = (m: Market, id: string, a: string) => as(c, m.provider.user, () => c.query("select public.provider_order_action($1, $2, null)", [id, a]));
const walk = async (m: Market, id: string, steps: string[]) => { for (const s of steps) await act(m, id, s); };
// The fixture service has no rental duration and eta 40 min: due 40 min after the scheduled time, auto-complete 2h after that.
const scheduledAgo = (id: string, hours: number) =>
  c.query("update public.service_orders set scheduled_at = now() - make_interval(secs => $2 * 3600) where id = $1", [id, hours]);
const row = async (id: string) => (await c.query("select status, auto_completed, completed_at from public.service_orders where id = $1", [id])).rows[0];

test("auto_complete_orders completes on-the-way and arrived orders 2 hours past their due time, with commission and ledger, once", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const [arrived, onWay, accepted, inGrace] = [await order(m), await order(m), await order(m), await order(m)];
  await walk(m, arrived, ["accept", "on_the_way", "arrived"]);
  await walk(m, onWay, ["accept", "on_the_way"]);
  await walk(m, accepted, ["accept"]);
  await walk(m, inGrace, ["accept", "on_the_way", "arrived"]);
  for (const id of [arrived, onWay, accepted]) await scheduledAgo(id, 6);
  await scheduledAgo(inGrace, 2);

  const done = (await c.query("select public.auto_complete_orders() n")).rows[0].n;
  expect(done).toBe(2);
  for (const id of [arrived, onWay]) expect(await row(id)).toMatchObject({ status: "completed", auto_completed: true });
  expect(await row(accepted)).toMatchObject({ status: "accepted", auto_completed: false });
  expect(await row(inGrace)).toMatchObject({ status: "arrived", auto_completed: false });

  const com = (await c.query("select owner_amount from public.commissions where service_order_id = $1", [arrived])).rows;
  expect(com).toEqual([{ owner_amount: "8001" }]);
  const led = (await c.query("select account, amount from public.ledger_entries where ref_id = $1 order by account", [onWay])).rows;
  expect(led).toEqual([
    { account: `cash_receivable:${m.provider.providerId}`, amount: "-8001" },
    { account: `owner:${m.owner}`, amount: "8001" },
  ]);
  const note = (await c.query("select count(*)::int n from public.notifications where type = 'service_order_auto_completed' and user_id = (select user_id from public.service_providers where id = $1)", [m.provider.providerId])).rows[0].n;
  expect(note).toBe(2);
  expect((await c.query("select public.auto_complete_orders() n")).rows[0].n).toBe(0);
  await expectError(act(m, arrived, "complete"), "BAD_TRANSITION");
  // Only the server (cron) runs it.
  await expectError(as(c, m.provider.user, () => c.query("select public.auto_complete_orders()")), "permission denied");
});

test("admin_stuck_orders lists overdue open orders and recent auto-completions with the provider's contact; admins only", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const [stuck, auto, fresh] = [await order(m), await order(m), await order(m)];
  await walk(m, stuck, ["accept"]);
  await walk(m, auto, ["accept", "on_the_way", "arrived"]);
  await walk(m, fresh, ["accept"]);
  await scheduledAgo(stuck, 2);
  await scheduledAgo(auto, 6);
  await c.query("select public.auto_complete_orders()");

  const list = (await as(c, m.admin, () => c.query("select public.admin_stuck_orders() j"))).rows[0].j as Record<string, unknown>[];
  const mine = list.filter((r) => [stuck, auto, fresh].includes(r.id as string));
  expect(mine.map((r) => [r.id, r.reason])).toEqual(expect.arrayContaining([[stuck, "overdue"], [auto, "auto_completed"]]));
  expect(mine).toHaveLength(2);
  expect(mine.find((r) => r.id === stuck)).toMatchObject({ status: "accepted", service_name: "آلة آيسكريم", provider_phone: expect.any(String), business_name: expect.any(String) });

  await expectError(as(c, m.owner, () => c.query("select public.admin_stuck_orders()")), "NOT_ALLOWED");
  const stranger = await createUser(c, { role: "owner" });
  await expectError(as(c, stranger, () => c.query("select public.admin_stuck_orders()")), "NOT_ALLOWED");
  await expectError(as(c, null, () => c.query("select public.admin_stuck_orders()")), "permission denied");
});
