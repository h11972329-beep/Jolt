import type pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError } from "./helpers";
import { activeTrial, approvedSupplier, payableSupplier, placeOrder, PAYOUT, publishedProduct } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const trialOwner = async () => { const o = await createUser(c, { role: "owner" }); await activeTrial(c, o); return o; };
const view = async (user: string, id: string) => (await q(user, "select public.order_view($1) v", [id]))[0].v;
const call = (user: string, fn: string, ...args: unknown[]) =>
  q(user, `select public.${fn}(${args.map((_, n) => `$${n + 1}`).join(", ")})`, args);
const stock = async (product: string) =>
  (await c.query("select quantity, stock_status from public.product_inventory where product_id = $1 and variant_id is null", [product])).rows[0];
/** Writes a row as old data would hold it, skipping the product live checks (they need a supplier session). */
async function raw(sql: string, args: unknown[]) {
  await c.query("set session_replication_role = replica");
  try { await c.query(sql, args); } finally { await c.query("set session_replication_role = origin"); }
}
/** A receipt file as the browser's signed upload leaves it. */
const receipt = async (order: string) => {
  const path = `${order}/${randomUUID()}.pdf`;
  await c.query("insert into storage.objects (bucket_id, name) values ('order-receipts', $1)", [path]);
  return path;
};
async function shop(extra: Record<string, unknown> = {}, methods?: Record<string, unknown>) {
  const s = await payableSupplier(c, methods);
  const product = await publishedProduct(c, s, extra);
  return { s, product, owner: await trialOwner() };
}

test("quote: partner price, quantity offer, fees, VAT and deposit in exact halalas", async () => {
  const s = await payableSupplier(c);
  await c.query("update public.suppliers set vat_number = '300000000000003' where id = $1", [s.supplierId]);
  const product = await publishedProduct(c, s, { base_price: 500000, partner_price: 420000, prices_include_vat: false, installation_available: true });
  await q(s.user, "select public.save_offer(null, $1, $2)", [product, { kind: "quantity", value: 5, value_kind: "percent", min_qty: 3 }]);
  const owner = await trialOwner();
  const quote = async (qty: number, method: string) =>
    (await q(owner, "select public.quote_order($1, null, $2, $3, true, true, $4) q", [product, s.cityId, qty, method]))[0].q;
  const big = await quote(4, "deposit");
  expect(big).toMatchObject({
    unit_price: 399000, items_total: 1596000, discount_total: 84000, delivery_fee: 15000, installation_fee: 5000,
    vat_rate: 15, vat_amount: 242400, total: 1858400, deposit_pct: 30, deposit_amount: 557520, due_on_delivery: 1300880,
    needs_confirmation: false, reasons: [],
  });
  expect(big.methods).toEqual(["bank_transfer", "payment_link", "cash_on_delivery", "deposit"]);
  const one = await quote(1, "bank_transfer");
  expect(one).toMatchObject({ unit_price: 420000, items_total: 420000, discount_total: 0, total: 506000, deposit_amount: null, due_on_delivery: 0 });
  const day = (n: number) => (await_date(n));
  expect(one.eta_from).toBe(day(2));
  expect(one.eta_to).toBe(day(5));
});
const riyadhToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const await_date = (n: number) => { const d = new Date(`${riyadhToday()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

test("quote refuses what cannot be bought", async () => {
  const { s, product, owner } = await shop();
  const other = (await c.query("select id from public.cities where id <> $1 and active order by id limit 1", [s.cityId])).rows[0].id;
  const quote = (city: number, qty: number, method: string | null, delivery = true) =>
    q(owner, "select public.quote_order($1, null, $2, $3, $4, false, $5)", [product, city, qty, delivery, method]);
  await expectError(quote(other, 1, null), "CITY_NOT_SERVED");
  await expectError(quote(s.cityId, 0, null), "QTY_INVALID");
  await expectError(quote(s.cityId, 10001, null), "QTY_INVALID");
  await expectError(quote(s.cityId, 1, "cheque"), "METHOD_UNAVAILABLE");
  await expectError(q(owner, "select public.quote_order($1, null, $2, 1, false, true, null)", [product, s.cityId]), "INSTALLATION_UNAVAILABLE");
  await expectError(q(s.admin, "select public.quote_order($1, null, $2, 1, true, false, null)", [product, s.cityId]), "NO_ACCESS");
  const lapsed = await trialOwner();
  await c.query("update public.subscriptions set status = 'expired', current_period_end = now() - interval '1 minute' where user_id = $1", [lapsed]);
  await expectError(q(lapsed, "select public.quote_order($1, null, $2, 1, true, false, null)", [product, s.cityId]), "NO_ACCESS");
  const neg = await publishedProduct(c, s, { price_type: "negotiable" });
  await expectError(q(owner, "select public.quote_order($1, null, $2, 1, true, false, null)", [neg, s.cityId]), "NEGOTIABLE_ONLY");
});

test("a fixed, in-stock order is confirmed at once and reserves stock", async () => {
  const { s, product, owner } = await shop({ quantity: 5 });
  const { id } = await placeOrder(c, owner, product, s.cityId, { quantity: 3 });
  const v = await view(owner, id);
  expect(v).toMatchObject({ role: "owner", status: "awaiting_payment", payment_state: "unpaid", payment_method: "bank_transfer",
    quantity: 3, needs_owner_approval: false, product_name: "جلسة خارجية 5 مقاعد" });
  expect(v.reference).toMatch(/^JP[0-9]{7}$/);
  expect(v.payout).toMatchObject({ iban: PAYOUT.iban, beneficiary: PAYOUT.beneficiary, bank_name: PAYOUT.bank_name });
  expect(v.events.map((e: { status: string }) => e.status)).toEqual(["new", "confirmed", "awaiting_payment"]);
  expect(await stock(product)).toEqual({ quantity: 2, stock_status: "in_stock" });
  const notes = (await c.query("select type from public.notifications where user_id = $1 and channel = 'in_app' and type like 'order_%'", [s.user])).rows.map((r) => r.type);
  expect(notes).toContain("order_new");
  const second = await placeOrder(c, owner, product, s.cityId, { quantity: 3 });
  expect((await view(owner, second.id)).status).toBe("awaiting_supplier");
  expect(second.quote.reasons).toEqual(["stock"]);
});

test("cash on delivery, stock on order and expired terms wait for the supplier", async () => {
  const { s, product, owner } = await shop();
  expect((await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" })).quote.reasons).toEqual(["cash_on_delivery"]);
  const onOrder = await publishedProduct(c, s, { stock_status: "on_order" });
  expect((await placeOrder(c, owner, onOrder, s.cityId)).quote.reasons).toEqual(["stock"]);
  const old = await publishedProduct(c, s, { base_price: 500000, partner_price: 420000 });
  await raw("update public.supplier_products set offer_valid_until = current_date - 2 where id = $1", [old]);
  const r = await placeOrder(c, owner, old, s.cityId);
  expect(r.quote).toMatchObject({ unit_price: 500000, reasons: ["terms_expired"], needs_confirmation: true });
});

test("PRICE_CHANGED when the price moved after the quote; address and rate rules", async () => {
  const { s, product, owner } = await shop({ base_price: 500000, partner_price: 420000 });
  const quote = (await q(owner, "select public.quote_order($1, null, $2, 1, true, false, 'bank_transfer') q", [product, s.cityId]))[0].q;
  await raw("update public.supplier_products set partner_price = 430000 where id = $1", [product]);
  const base = { product, variant: null, city: s.cityId, quantity: 1, delivery: true, installation: false, method: "bank_transfer", address: "حي النرجس، شارع الأمير سلطان" };
  await expectError(q(owner, "select public.place_order($1)", [{ ...base, expected_total: quote.total }]), "PRICE_CHANGED");
  await expectError(q(owner, "select public.place_order($1)", [{ ...base, address: "حي", expected_total: quote.total + 10000 }]), "ADDRESS_INVALID");
  await expectError(q(owner, "select public.place_order($1)", [{ ...base, method: null, expected_total: quote.total + 10000 }]), "METHOD_UNAVAILABLE");
  for (let n = 0; n < 10; n++) await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" });
  await expectError(placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" }), "RATE_LIMITED");
});

test("supplier changes need the owner's acceptance; cash on delivery completes only once paid", async () => {
  const { s, product, owner } = await shop();
  const { id, quote } = await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" });
  await expectError(call(owner, "supplier_confirm_order", id, {}), "NOT_FOUND");
  await call(s.user, "supplier_confirm_order", id, { delivery_fee: 25000, note: "المسافة أبعد" });
  let v = await view(owner, id);
  expect(v).toMatchObject({ status: "awaiting_supplier", needs_owner_approval: true, delivery_fee: 25000, total: quote.total + 10000 });
  await expectError(call(s.user, "supplier_confirm_order", id, {}), "BAD_STATE");
  await expectError(call(s.user, "supplier_advance_order", id, "preparing"), "BAD_STATE");
  await call(owner, "owner_accept_changes", id);
  v = await view(owner, id);
  expect(v).toMatchObject({ status: "preparing", payment_state: "unpaid", needs_owner_approval: false });
  await expectError(call(s.user, "supplier_advance_order", id, "completed"), "BAD_STATE");
  await call(s.user, "supplier_advance_order", id, "delivered");
  await expectError(call(owner, "owner_confirm_receipt", id), "PAYMENT_PENDING");
  await call(s.user, "supplier_confirm_payment", id);
  await call(owner, "owner_confirm_receipt", id);
  v = await view(s.user, id);
  expect(v).toMatchObject({ role: "supplier", status: "completed", payment_state: "paid" });
  expect(v.events.map((e: { status: string }) => e.status)).toEqual(
    ["new", "awaiting_supplier", "awaiting_supplier", "confirmed", "preparing", "delivered", "delivered", "completed"]);
});

test("bank transfer: receipt rules, supplier confirms, delivery steps, owner completes", async () => {
  const { s, product, owner } = await shop();
  const { id } = await placeOrder(c, owner, product, s.cityId);
  await expectError(call(owner, "owner_report_payment", id, null), "FILE_INVALID");
  await expectError(call(owner, "owner_report_payment", id, `${randomUUID()}/${randomUUID()}.pdf`), "FILE_INVALID");
  await expectError(call(owner, "owner_report_payment", id, `${id}/${randomUUID()}.pdf`), "FILE_MISSING");
  await expectError(call(s.user, "supplier_advance_order", id, "preparing"), "BAD_STATE");
  const path = await receipt(id);
  await call(owner, "owner_report_payment", id, path);
  expect((await view(s.user, id))).toMatchObject({ payment_state: "proof_sent", receipts: [path] });
  await expectError(call(owner, "supplier_confirm_payment", id), "NOT_FOUND");
  await call(s.user, "supplier_confirm_payment", id);
  expect(await view(owner, id)).toMatchObject({ status: "paid", payment_state: "paid" });
  for (const step of ["preparing", "shipped", "out_for_delivery", "delivered"]) await call(s.user, "supplier_advance_order", id, step);
  await call(owner, "owner_confirm_receipt", id);
  expect((await view(owner, id)).status).toBe("completed");
  const n = (await c.query("select count(*)::int n from public.notifications where user_id = $1 and type = 'order_update' and channel = 'in_app'", [owner])).rows[0].n;
  expect(n).toBeGreaterThanOrEqual(5);
});

test("deposit: deposit_paid then paid", async () => {
  const { s, product, owner } = await shop();
  const { id, quote } = await placeOrder(c, owner, product, s.cityId, { method: "deposit" });
  expect(quote.deposit_amount).toBe(Math.round(quote.total * 0.3));
  await call(owner, "owner_report_payment", id, null);
  await call(s.user, "supplier_confirm_payment", id);
  expect(await view(owner, id)).toMatchObject({ status: "preparing", payment_state: "deposit_paid" });
  await call(s.user, "supplier_advance_order", id, "delivered");
  await expectError(call(owner, "owner_confirm_receipt", id), "PAYMENT_PENDING");
  await call(s.user, "supplier_confirm_payment", id);
  await call(owner, "owner_confirm_receipt", id);
  expect(await view(owner, id)).toMatchObject({ status: "completed", payment_state: "paid" });
});

test("cancel rules restore reserved stock exactly once", async () => {
  const { s, product, owner } = await shop({ quantity: 5 });
  const a = await placeOrder(c, owner, product, s.cityId, { quantity: 2 });
  expect((await stock(product)).quantity).toBe(3);
  await expectError(call(owner, "cancel_order", a.id, "cancelled", ""), "REASON_REQUIRED");
  await call(owner, "cancel_order", a.id, "cancelled", "غيرت رأيي");
  expect((await stock(product)).quantity).toBe(5);
  await expectError(call(owner, "cancel_order", a.id, "cancelled", "مرة أخرى"), "BAD_STATE");
  expect((await stock(product)).quantity).toBe(5);
  const b = await placeOrder(c, owner, product, s.cityId, { quantity: 1 });
  await call(owner, "owner_report_payment", b.id, await receipt(b.id));
  await call(s.user, "supplier_confirm_payment", b.id);
  await expectError(call(owner, "cancel_order", b.id, "cancelled", "تأخر"), "BAD_STATE");
  await call(s.user, "supplier_advance_order", b.id, "shipped");
  await call(s.user, "cancel_order", b.id, "returned", "أعيد المنتج واسترجع المبلغ");
  expect(await view(owner, b.id)).toMatchObject({ status: "returned", cancel_reason: "أعيد المنتج واسترجع المبلغ" });
  expect((await stock(product)).quantity).toBe(4);
});

test("timeouts cancel stale orders and complete delivered paid ones", async () => {
  const { s, product, owner } = await shop();
  const unpaid = await placeOrder(c, owner, product, s.cityId);
  const waiting = await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" });
  const done = await placeOrder(c, owner, product, s.cityId);
  await call(owner, "owner_report_payment", done.id, await receipt(done.id));
  await call(s.user, "supplier_confirm_payment", done.id);
  await call(s.user, "supplier_advance_order", done.id, "delivered");
  await c.query("update public.supplier_orders set status_changed_at = now() - interval '73 hours' where id = any($1)", [[unpaid.id, waiting.id]]);
  await c.query("update public.supplier_orders set delivered_at = now() - interval '8 days' where id = $1", [done.id]);
  await expectError(q(owner, "select public.run_order_timeouts()"), "permission denied");
  const r = (await c.query("select public.run_order_timeouts() r")).rows[0].r;
  expect(r.cancelled).toBeGreaterThanOrEqual(2);
  expect(r.completed).toBeGreaterThanOrEqual(1);
  expect((await view(owner, unpaid.id)).status).toBe("cancelled");
  expect((await view(owner, waiting.id)).status).toBe("cancelled");
  expect((await view(owner, done.id)).status).toBe("completed");
});

test("isolation, the payout snapshot, lists and counts", async () => {
  const { s, product, owner } = await shop();
  const { id } = await placeOrder(c, owner, product, s.cityId);
  const stranger = await trialOwner();
  const other = await approvedSupplier(c);
  for (const u of [stranger, other.user]) {
    expect(await q(u, "select * from public.supplier_orders where id = $1", [id])).toHaveLength(0);
    await expectError(view(u, id), "NOT_FOUND");
    await expectError(call(u, "cancel_order", id, "cancelled", "ليس طلبي"), "NOT_FOUND");
  }
  await expectError(call(other.user, "supplier_confirm_payment", id), "NOT_FOUND");
  expect((await view(s.admin, id)).role).toBe("admin");
  await q(s.user, "select public.submit_payout_details($1)", [{ ...PAYOUT, iban: "SA4420000001234567891234" }]);
  await q(s.admin, "select public.admin_review_payout($1, 'approve', null)", [s.supplierId]);
  expect((await view(owner, id)).payout.iban).toBe(PAYOUT.iban);
  const mine = (await q(owner, "select r from public.my_orders('all', null) r")).map((x) => x.r);
  expect(mine.map((r) => r.id)).toEqual([id]);
  const theirs = (await q(s.user, "select r from public.my_orders('active', 'خارجية') r")).map((x) => x.r);
  expect(theirs[0]).toMatchObject({ id, owner_name: "مستخدم تجريبي", status: "awaiting_payment" });
  expect(await q(s.user, "select r from public.my_orders('done', null) r")).toHaveLength(0);
  const counts = (await q(s.user, "select public.supplier_order_counts() c"))[0].c;
  expect(counts).toMatchObject({ new: 1, in_progress: 0, completed: 0 });
  expect(Number(counts.total_value)).toBeGreaterThan(0);
});

test("the order's conversation stays writable after the product is hidden", async () => {
  const { s, product, owner } = await shop();
  const { id } = await placeOrder(c, owner, product, s.cityId);
  const inquiry = (await view(owner, id)).inquiry_id as string;
  const msgs = await q(owner, "select body from public.inquiry_messages where inquiry_id = $1", [inquiry]);
  expect(msgs[0].body).toMatch(/^طلب شراء JP[0-9]{7}/);
  await q(s.user, "select public.set_product_visibility($1, true)", [product]);
  await q(owner, "select public.send_inquiry_message($1, 'متى يصل الطلب؟', '{}')", [inquiry]);
  await q(s.user, "select public.send_inquiry_message($1, 'غداً إن شاء الله', '{}')", [inquiry]);
  expect((await q(owner, "select public.inquiry_view($1) v", [inquiry]))[0].v.locked).toBe(false);
  await call(owner, "cancel_order", id, "cancelled", "لا حاجة");
  await c.query("update public.supplier_orders set status_changed_at = now() - interval '31 days' where id = $1", [id]);
  await expectError(q(owner, "select public.send_inquiry_message($1, 'مرحبا', '{}')", [inquiry]), "INQUIRY_LOCKED");
  expect((await q(owner, "select public.inquiry_view($1) v", [inquiry]))[0].v.locked).toBe(true);
});

test("product_purchase_options says whether the buy button shows", async () => {
  const { s, product, owner } = await shop();
  const opts = (await q(owner, "select public.product_purchase_options($1, $2) o", [product, s.cityId]))[0].o;
  expect(opts).toEqual({ buyable: true, negotiable: true, negotiation_id: null, methods: ["bank_transfer", "payment_link", "cash_on_delivery", "deposit"] });
  const plain = await approvedSupplier(c);
  const p2 = await publishedProduct(c, plain);
  expect((await q(owner, "select public.product_purchase_options($1, $2) o", [p2, plain.cityId]))[0].o).toEqual({ buyable: false, negotiable: false, negotiation_id: null, methods: [] });
});

test("final review: a live free-delivery offer makes delivery free at checkout", async () => {
  const { s, product, owner } = await shop();
  await q(s.user, "select public.save_offer(null, $1, $2)", [product, { kind: "free_delivery" }]);
  const quote = (await q(owner, "select public.quote_order($1, null, $2, 1, true, false, 'bank_transfer') q", [product, s.cityId]))[0].q;
  expect(quote.delivery_fee).toBe(0);
});

test("final review: a supplier change is priced from the order's own terms, not today's catalogue", async () => {
  const { s, product, owner } = await shop();
  const { id } = await placeOrder(c, owner, product, s.cityId, { method: "deposit", quantity: 1 });
  await c.query("update public.supplier_orders set status = 'awaiting_supplier' where id = $1", [id]);
  const before = await view(owner, id);
  // The supplier later raises the deposit to 50%, registers for VAT and stops offering deposits.
  await q(s.user, "select public.save_payment_methods($1)", [{ bank_transfer: true, deposit: true, deposit_pct: 50 }]);
  await q(s.user, "select public.save_payment_methods($1)", [{ bank_transfer: true }]);
  await c.query("update public.suppliers set vat_number = '300000000000003' where id = $1", [s.supplierId]);
  await call(s.user, "supplier_confirm_order", id, { delivery_fee: 25000 });
  const after = await view(owner, id);
  expect(after.vat_rate).toBe(before.vat_rate);
  expect(after.vat_amount).toBe(0);
  expect(after.deposit_pct).toBe(30);
  expect(after.total).toBe(before.total + 10000);
  expect(after.deposit_amount).toBe(Math.round(after.total * 0.3));
  expect(after.due_on_delivery).toBe(after.total - after.deposit_amount);
  expect(after.needs_owner_approval).toBe(true);
});

test("final review: a date-only change needs the owner, and an answered order is not cancelled as unanswered", async () => {
  const { s, product, owner } = await shop();
  const { id } = await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" });
  await c.query("update public.supplier_orders set status_changed_at = now() - interval '71 hours' where id = $1", [id]);
  const from = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
  await call(s.user, "supplier_confirm_order", id, { eta_from: from, eta_to: to });
  const v = await view(owner, id);
  expect(v).toMatchObject({ status: "awaiting_supplier", needs_owner_approval: true, eta_from: from, eta_to: to });
  await c.query("update public.supplier_orders set status_changed_at = status_changed_at - interval '2 hours' where id = $1 and status_changed_at < now() - interval '1 hour'", [id]);
  await c.query("select public.run_order_timeouts()");
  expect((await view(owner, id)).status).toBe("awaiting_supplier");
});
