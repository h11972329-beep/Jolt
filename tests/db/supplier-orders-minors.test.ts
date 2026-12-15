import type pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError } from "./helpers";
import { activeTrial, payableSupplier, placeOrder, publishedProduct } from "./fixtures";

let c: pg.Client;
let c2: pg.Client;
beforeAll(async () => { c = await db(); c2 = await db(); });
afterAll(async () => { await c?.end(); await c2?.end(); });

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const trialOwner = async () => { const o = await createUser(c, { role: "owner" }); await activeTrial(c, o); return o; };
const view = async (user: string, id: string) => (await q(user, "select public.order_view($1) v", [id]))[0].v;
const call = (user: string, fn: string, ...args: unknown[]) =>
  q(user, `select public.${fn}(${args.map((_, n) => `$${n + 1}`).join(", ")})`, args);
async function raw(sql: string, args: unknown[]) {
  await c.query("set session_replication_role = replica");
  try { await c.query(sql, args); } finally { await c.query("set session_replication_role = origin"); }
}
const receipt = async (order: string) => {
  const path = `${order}/${randomUUID()}.pdf`;
  await c.query("insert into storage.objects (bucket_id, name) values ('order-receipts', $1)", [path]);
  return path;
};
/** Opens a transaction on `cl` as `user` and leaves it open. */
async function openAs(cl: pg.Client, user: string) {
  await cl.query("begin");
  await cl.query("set local role authenticated");
  await cl.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated" })]);
}
const placeArgs = (product: string, city: number, total: number) => ({ product, variant: null, city, quantity: 1, delivery: true,
  installation: false, method: "bank_transfer", address: "حي النرجس، شارع الأمير سلطان", note: null, expected_total: total });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("minor 1: two owners racing for the last unit — the second waits for the supplier instead of failing", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s, { quantity: 1 });
  const [a, b] = [await trialOwner(), await trialOwner()];
  const total = (await q(a, "select public.quote_order($1, null, $2, 1, true, false, 'bank_transfer') q", [product, s.cityId]))[0].q.total;
  await openAs(c, a);
  await c.query("select public.place_order($1)", [placeArgs(product, s.cityId, total)]);
  await openAs(c2, b);
  const second = c2.query("select public.place_order($1) id", [placeArgs(product, s.cityId, total)]);
  await wait(300);
  await c.query("commit");
  let id: string;
  try { id = (await second).rows[0].id; await c2.query("commit"); } catch (e) { await c2.query("rollback"); throw e; }
  expect(await view(b, id)).toMatchObject({ status: "awaiting_supplier" });
});

test("minor 2: reserving stock for an order is not blocked by the product's live checks", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s, { quantity: 5 });
  const owner = await trialOwner();
  const { id } = await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" });
  await raw("update public.supplier_products set description = null where id = $1", [product]);
  await call(s.user, "supplier_confirm_order", id, {});
  expect(await view(owner, id)).toMatchObject({ status: "preparing" });
  await call(s.user, "cancel_order", id, "cancelled", "تعذّر التوريد");
  expect((await c.query("select quantity from public.product_inventory where product_id = $1", [product])).rows[0].quantity).toBe(5);
});

test("minor 3: a changed deposit is a changed price even when the total is the same", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const quote = (await q(owner, "select public.quote_order($1, null, $2, 1, true, false, 'deposit') q", [product, s.cityId]))[0].q;
  await q(s.user, "select public.save_payment_methods($1)", [{ bank_transfer: true, payment_link: true, cash_on_delivery: true, deposit: true, deposit_pct: 50 }]);
  await expectError(q(owner, "select public.place_order($1)", [{ ...placeArgs(product, s.cityId, quote.total), method: "deposit",
    expected_deposit: quote.deposit_amount }]), "PRICE_CHANGED");
  await expectError(q(owner, "select public.place_order($1)", [{ ...placeArgs(product, s.cityId, quote.total), method: "deposit" }]), "PRICE_CHANGED");
});

test("minor 4: receipts are not duplicated, a re-report needs a new one, and a deposit by transfer needs one", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const { id } = await placeOrder(c, owner, product, s.cityId);
  const path = await receipt(id);
  await call(owner, "owner_report_payment", id, path);
  await expectError(call(owner, "owner_report_payment", id, path), "FILE_INVALID");
  await expectError(call(owner, "owner_report_payment", id, null), "FILE_INVALID");
  for (let n = 0; n < 4; n++) await call(owner, "owner_report_payment", id, await receipt(id));
  await expectError(call(owner, "owner_report_payment", id, await receipt(id)), "TOO_MANY_FILES");
  expect((await view(owner, id)).receipts).toHaveLength(5);

  const dep = (await placeOrder(c, owner, product, s.cityId, { method: "deposit" })).id;
  await raw("update public.supplier_orders set payout = payout - 'payment_link' where id = $1", [dep]);
  await expectError(call(owner, "owner_report_payment", dep, null), "FILE_INVALID");
  await call(owner, "owner_report_payment", dep, await receipt(dep));
});

test("minor 5: one owner placing twice at once gets two orders and one conversation", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s, { quantity: 50 });
  const owner = await trialOwner();
  const total = (await q(owner, "select public.quote_order($1, null, $2, 1, true, false, 'bank_transfer') q", [product, s.cityId]))[0].q.total;
  await openAs(c, owner);
  await c.query("select public.place_order($1)", [placeArgs(product, s.cityId, total)]);
  await openAs(c2, owner);
  const second = c2.query("select public.place_order($1) id", [placeArgs(product, s.cityId, total)]);
  await wait(300);
  await c.query("commit");
  try { await second; await c2.query("commit"); } catch (e) { await c2.query("rollback"); throw e; }
  const r = (await c.query("select (select count(*)::int from public.supplier_orders where owner_id = $1) orders, " +
    "(select count(*)::int from public.supplier_inquiries where owner_id = $1) inquiries", [owner])).rows[0];
  expect(r).toEqual({ orders: 2, inquiries: 1 });
});
