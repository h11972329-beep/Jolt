import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectDenied, expectError } from "./helpers";
import { activeTrial, approvedSupplier, payableSupplier, placeOrder, publishedProduct, startNegotiation } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const trialOwner = async () => { const o = await createUser(c, { role: "owner" }); await activeTrial(c, o); return o; };
const view = async (user: string, id: string) => (await q(user, "select public.negotiation_view($1) v", [id]))[0].v;
const call = (user: string, fn: string, ...args: unknown[]) =>
  q(user, `select public.${fn}(${args.map((_, n) => `$${n + 1}`).join(", ")}) r`, args).then((r) => r[0].r);
async function shop(extra: Record<string, unknown> = {}) {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s, extra);
  return { s, product, owner: await trialOwner() };
}
const hoursFromNow = (iso: string) => (new Date(iso).getTime() - Date.now()) / 3600e3;

test("start: offer recorded, supplier's turn, conversation message, notification", async () => {
  const { s, product, owner } = await shop();
  const id = await startNegotiation(c, owner, product, s.cityId, { quantity: 2, unit_price: 390000, note: "سعر الجملة؟" });
  const v = await view(owner, id);
  expect(v).toMatchObject({ status: "open", turn: "supplier", role: "owner", quantity: 2 });
  expect(v.reference).toMatch(/^JN[0-9]{7}$/);
  expect(v.offers).toHaveLength(1);
  expect(v.offers[0]).toMatchObject({ actor: "owner", unit_price: 390000, quantity: 2, note: "سعر الجملة؟", delivery_fee: null });
  const msg = (await c.query("select body from public.inquiry_messages where inquiry_id = $1 order by created_at desc, id desc limit 1", [v.inquiry_id])).rows[0].body;
  expect(msg).toMatch(/^تفاوض JN[0-9]{7}/);
  const n = (await c.query("select count(*)::int n from public.notifications where user_id = $1 and type = 'negotiation_new'", [s.user])).rows[0].n;
  expect(n).toBeGreaterThanOrEqual(1);
});

test("start refuses: no methods, a second open one, bad price, admin and supplier; negotiable products allowed", async () => {
  const { s, product, owner } = await shop({ price_type: "negotiable" });
  await startNegotiation(c, owner, product, s.cityId);
  await expectError(startNegotiation(c, owner, product, s.cityId), "NEGOTIATION_OPEN");
  const other = await trialOwner();
  await expectError(startNegotiation(c, other, product, s.cityId, { unit_price: 0 }), "PRICE_INVALID");
  await expectError(startNegotiation(c, s.admin, product, s.cityId), "NO_ACCESS");
  await expectError(startNegotiation(c, s.user, product, s.cityId), "NO_ACCESS");
  const plain = await approvedSupplier(c);
  const p2 = await publishedProduct(c, plain);
  await expectError(startNegotiation(c, other, p2, plain.cityId), "METHOD_UNAVAILABLE");
});

test("turns: counter flips the turn; out of turn, after acceptance, or past 20 offers is refused", async () => {
  const { s, product, owner } = await shop();
  const id = await startNegotiation(c, owner, product, s.cityId);
  await expectError(call(owner, "negotiation_counter", id, { unit_price: 395000, quantity: 1 }), "NOT_YOUR_TURN");
  await call(s.user, "negotiation_counter", id, { unit_price: 420000, quantity: 1, delivery_fee: 12000, lead_days_min: 2, lead_days_max: 4 });
  expect((await view(owner, id)).turn).toBe("owner");
  await expectError(call(s.user, "negotiation_accept", id), "NOT_YOUR_TURN");
  const quote = await call(owner, "negotiation_accept", id);
  expect(quote).toMatch(/^[0-9a-f-]{36}$/);
  await expectError(call(owner, "negotiation_accept", id), "BAD_STATE");
  await expectError(call(s.user, "negotiation_counter", id, { unit_price: 1, quantity: 1 }), "BAD_STATE");
  expect((await c.query("select count(*)::int n from public.supplier_quotes where negotiation_id = $1", [id])).rows[0].n).toBe(1);

  const long = await startNegotiation(c, await trialOwner(), product, s.cityId);
  const longOwner = (await c.query("select owner_id from public.supplier_negotiations where id = $1", [long])).rows[0].owner_id;
  for (let n = 1; n < 20; n++) {
    await call(n % 2 ? s.user : longOwner, "negotiation_counter", long, { unit_price: 400000 + n, quantity: 1 });
  }
  await expectError(call(s.user, "negotiation_counter", long, { unit_price: 1, quantity: 1 }), "TOO_MANY_OFFERS");
});

test("accept prices the quote in the database", async () => {
  const s = await payableSupplier(c);
  await c.query("update public.suppliers set vat_number = '300000000000003' where id = $1", [s.supplierId]);
  const product = await publishedProduct(c, s, { prices_include_vat: false, base_price: 450000 });
  const owner = await trialOwner();
  const id = await startNegotiation(c, owner, product, s.cityId, { quantity: 2, unit_price: 350000 });
  await call(s.user, "negotiation_counter", id, { unit_price: 380000, quantity: 2, delivery_fee: 10000, lead_days_min: 3, lead_days_max: 6, valid_days: 5 });
  await call(owner, "negotiation_accept", id);
  const v = await view(owner, id);
  expect(v.status).toBe("agreed");
  expect(v.quote).toMatchObject({ status: "active", quantity: 2, unit_price: 380000, items_total: 760000, discount_total: 0,
    delivery_fee: 10000, installation_fee: 0, vat_rate: 15, vat_amount: 115500, total: 885500, lead_days_min: 3, lead_days_max: 6 });
  expect(hoursFromNow(v.quote.valid_until)).toBeGreaterThan(119.9);
  expect(hoursFromNow(v.quote.valid_until)).toBeLessThan(120.1);

  const id2 = await startNegotiation(c, await trialOwner(), product, s.cityId, { unit_price: 400000 });
  await call(s.user, "negotiation_accept", id2);
  const v2 = await view(s.user, id2);
  expect(v2.quote).toMatchObject({ unit_price: 400000, delivery_fee: v2.base_delivery_fee, lead_days_min: v2.base_lead_min, lead_days_max: v2.base_lead_max });
  expect(hoursFromNow(v2.quote.valid_until)).toBeGreaterThan(71.9);
  expect(hoursFromNow(v2.quote.valid_until)).toBeLessThan(72.1);
});

test("supplier counter rules; the owner cannot set fees", async () => {
  const { s, product, owner } = await shop();
  const id = await startNegotiation(c, owner, product, s.cityId, { delivery: false, installation: false, delivery_fee: 5000 } as never);
  expect((await view(owner, id)).offers[0].delivery_fee).toBeNull();
  await expectError(call(s.user, "negotiation_counter", id, { unit_price: 400000, quantity: 1, delivery_fee: 5000 }), "AMOUNT_INVALID");
  await expectError(call(s.user, "negotiation_counter", id, { unit_price: 400000, quantity: 1, lead_days_min: 5, lead_days_max: 2 }), "LEAD_DAYS_INVALID");
  await expectError(call(s.user, "negotiation_counter", id, { unit_price: 400000, quantity: 1, valid_days: 31 }), "VALIDITY_INVALID");
  await expectError(call(s.user, "negotiation_counter", id, { unit_price: -1, quantity: 1 }), "PRICE_INVALID");
  await expectError(call(s.user, "negotiation_counter", id, { unit_price: 400000, quantity: 0 }), "QTY_INVALID");
  await call(s.user, "negotiation_counter", id, { unit_price: 410000, quantity: 1 });
  await call(owner, "negotiation_counter", id, { unit_price: 405000, quantity: 1, delivery_fee: 1, valid_days: 30 });
  const last = (await view(owner, id)).offers.at(-1);
  expect(last).toMatchObject({ actor: "owner", delivery_fee: null, valid_days: null });
});

test("decline and withdraw end it; a hidden product locks counter and accept but not withdraw", async () => {
  const { s, product, owner } = await shop();
  const id = await startNegotiation(c, owner, product, s.cityId);
  await expectError(call(s.user, "negotiation_decline", id, ""), "REASON_REQUIRED");
  await call(s.user, "negotiation_decline", id, "السعر أقل من التكلفة");
  expect(await view(owner, id)).toMatchObject({ status: "declined", end_reason: "السعر أقل من التكلفة" });

  const id2 = await startNegotiation(c, owner, product, s.cityId);
  await q(s.user, "select public.set_product_visibility($1, true)", [product]);
  await expectError(call(s.user, "negotiation_counter", id2, { unit_price: 400000, quantity: 1 }), "INQUIRY_LOCKED");
  await expectError(call(s.user, "negotiation_accept", id2), "INQUIRY_LOCKED");
  await call(owner, "negotiation_withdraw", id2, "لم أعد أحتاجه");
  expect((await view(owner, id2)).status).toBe("withdrawn");
  await expectError(call(owner, "negotiation_withdraw", id2, "مرة أخرى"), "BAD_STATE");
});

test("isolation, lists and counts", async () => {
  const { s, product, owner } = await shop();
  const id = await startNegotiation(c, owner, product, s.cityId);
  const stranger = await trialOwner();
  const rival = await payableSupplier(c);
  await expectError(view(stranger, id), "NOT_FOUND");
  await expectError(view(rival.user, id), "NOT_FOUND");
  await expectError(call(rival.user, "negotiation_counter", id, { unit_price: 1, quantity: 1 }), "NOT_FOUND");
  expect(await q(stranger, "select * from public.my_negotiations('all', null)")).toHaveLength(0);
  expect(await q(stranger, "select * from public.supplier_negotiations")).toHaveLength(0);
  const list = (who: string, f: string) => q(who, "select j from public.my_negotiations($1, null) j", [f]).then((r) => r.map((x) => x.j.id));
  expect(await list(s.user, "my_turn")).toEqual([id]);
  expect(await list(owner, "their_turn")).toEqual([id]);
  expect(await list(owner, "my_turn")).toEqual([]);
  expect((await q(s.user, "select public.supplier_negotiation_counts() n"))[0].n).toEqual({ my_turn: 1, open: 1 });
  await call(owner, "negotiation_withdraw", id, "تغيّر رأيي");
  expect(await list(owner, "ended")).toEqual([id]);
  await expectDenied(q(owner, "insert into public.negotiation_offers (negotiation_id, actor, quantity, unit_price) values ($1, 'owner', 1, 1)", [id]));
  await expectDenied(q(owner, "update public.supplier_negotiations set status = 'agreed' where id = $1", [id]));
  await expectDenied(q(null, "select public.negotiation_view($1)", [id]));
  await expectDenied(q(owner, "select public.run_negotiation_timeouts()"));
});

test("timeouts expire unanswered offers and unused quotes", async () => {
  const { s, product, owner } = await shop();
  const stale = await startNegotiation(c, owner, product, s.cityId);
  await c.query("update public.supplier_negotiations set last_offer_at = now() - interval '73 hours' where id = $1", [stale]);
  const agreed = await startNegotiation(c, await trialOwner(), product, s.cityId);
  await call(s.user, "negotiation_accept", agreed);
  await c.query("update public.supplier_quotes set valid_until = now() - interval '1 minute' where negotiation_id = $1", [agreed]);
  const r = await asService(c, async () => (await c.query("select public.run_negotiation_timeouts() r")).rows[0].r);
  expect(r.expired).toBeGreaterThanOrEqual(1);
  expect(r.quotes_expired).toBeGreaterThanOrEqual(1);
  expect((await view(owner, stale)).status).toBe("expired");
  expect((await view(s.user, agreed))).toMatchObject({ status: "quote_expired", quote: { status: "expired" } });
});

test("product_purchase_options shows negotiate and the open negotiation", async () => {
  const { s, product, owner } = await shop({ price_type: "negotiable" });
  const opts = async () => (await q(owner, "select public.product_purchase_options($1, $2) o", [product, s.cityId]))[0].o;
  expect(await opts()).toMatchObject({ buyable: false, negotiable: true, negotiation_id: null });
  const id = await startNegotiation(c, owner, product, s.cityId);
  expect((await opts()).negotiation_id).toBe(id);
  void placeOrder;
});

const agreedQuote = async (extra: Record<string, unknown> = {}, quantity = 1) => {
  const { s, product, owner } = await shop(extra);
  const id = await startNegotiation(c, owner, product, s.cityId, { quantity });
  const quote = await call(s.user, "negotiation_accept", id) as string;
  return { s, product, owner, id, quote };
};
const checkout = (owner: string, quote: string, method: string | null) =>
  q(owner, "select public.quote_checkout($1, $2) q", [quote, method]).then((r) => r[0].q);
const buy = async (owner: string, quote: string, method = "bank_transfer", over: Record<string, unknown> = {}) => {
  const co = await checkout(owner, quote, method);
  return call(owner, "place_quote_order", { quote, method, address: "حي النرجس، شارع الأمير سلطان", note: null,
    expected_total: co.total, expected_deposit: co.deposit_amount, ...over }) as Promise<string>;
};
const orderView = async (user: string, id: string) => (await q(user, "select public.order_view($1) v", [id]))[0].v;

test("a quote becomes an order at its amounts, once", async () => {
  const { s, owner, id, quote } = await agreedQuote({ quantity: 5 });
  const co = await checkout(owner, quote, "deposit");
  expect(co).toMatchObject({ deposit_pct: 30, methods: ["bank_transfer", "payment_link", "cash_on_delivery", "deposit"] });
  expect(co.deposit_amount).toBe(Math.round(co.total * 0.3));
  const order = await buy(owner, quote);
  const o = await orderView(owner, order);
  const nv = await view(owner, id);
  expect(o).toMatchObject({ status: "awaiting_payment", total: nv.quote.total, unit_price: nv.quote.unit_price, quote_id: quote });
  expect(nv).toMatchObject({ status: "ordered", order_id: order, quote: { status: "ordered", order_id: order } });
  await expectError(buy(owner, quote), "QUOTE_EXPIRED");
  const n = (await c.query("select count(*)::int n from public.notifications where user_id = $1 and type = 'order_new'", [s.user])).rows[0].n;
  expect(n).toBeGreaterThanOrEqual(1);
});

test("quote checkout refuses an expired quote, another owner, a stale deposit and a method turned off", async () => {
  const a = await agreedQuote();
  await expectError(checkout(await trialOwner(), a.quote, null), "NOT_FOUND");
  await expectError(buy(await trialOwner(), a.quote), "NOT_FOUND");
  const co = await checkout(a.owner, a.quote, "deposit");
  await q(a.s.user, "select public.save_payment_methods($1)", [{ bank_transfer: true, payment_link: false, cash_on_delivery: false, deposit: true, deposit_pct: 50 }]);
  await expectError(buy(a.owner, a.quote, "deposit", { expected_deposit: co.deposit_amount }), "PRICE_CHANGED");
  await expectError(buy(a.owner, a.quote, "cash_on_delivery"), "METHOD_UNAVAILABLE");
  await expectError(buy(a.owner, a.quote, "bank_transfer", { expected_total: co.total + 1 }), "PRICE_CHANGED");
  await c.query("update public.supplier_quotes set valid_until = now() - interval '1 minute' where id = $1", [a.quote]);
  await expectError(buy(a.owner, a.quote), "QUOTE_EXPIRED");
});

test("short stock waits for the supplier, and the supplier cannot reprice a quote order", async () => {
  const { s, owner, quote } = await agreedQuote({ quantity: 2 }, 10);
  const order = await buy(owner, quote);
  expect((await orderView(owner, order)).status).toBe("awaiting_supplier");
  await expectError(call(s.user, "supplier_confirm_order", order, { unit_price: 1 }), "QUOTE_LOCKED");
  await expectError(call(s.user, "supplier_confirm_order", order, { delivery_fee: 0 }), "QUOTE_LOCKED");
  const day = (n: number) => { const d = new Date(Date.now() + 3 * 3600e3); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const o = await orderView(owner, order);
  await call(s.user, "supplier_confirm_order", order, { unit_price: o.unit_price, delivery_fee: o.delivery_fee,
    installation_fee: o.installation_fee, eta_from: day(5), eta_to: day(9) });
  expect(await orderView(owner, order)).toMatchObject({ needs_owner_approval: true, eta_from: day(5), unit_price: o.unit_price });
});
