import type pg from "pg";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError, makeAdmin } from "./helpers";
import { activeTrial, completeProduct, payableSupplier, placeOrder, publishedProduct, startNegotiation } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => { c = await db(); admin = await createUser(c, { role: "owner" }); await makeAdmin(c, admin); });
afterAll(async () => c?.end());
// Agreements and commission are platform-wide: each test starts without them.
afterEach(async () => {
  await c.query("delete from public.supplier_agreement_acceptances; delete from public.supplier_agreements");
  await c.query("update public.partner_commission_settings set enabled = false, pct = 0; delete from public.partner_commission_overrides");
});

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const call = (user: string, fn: string, ...args: unknown[]) =>
  q(user, `select public.${fn}(${args.map((_, n) => `$${n + 1}`).join(", ")}) r`, args).then((r) => r[0].r);
const rows = (user: string, fn: string, ...args: unknown[]) =>
  q(user, `select * from public.${fn}(${args.map((_, n) => `$${n + 1}`).join(", ")}) r`, args).then((r) => r.map((x) => x.r));
const trialOwner = async () => { const o = await createUser(c, { role: "owner" }); await activeTrial(c, o); return o; };
const BODY = "اتفاقية موردي Jolt: يلتزم المورد بصحة الأسعار والعروض المعلنة وبمواعيد التسليم المتفق عليها مع العميل.";
const agreementOk = async (sid: string) => (await c.query("select public.agreement_ok($1) r", [sid])).rows[0].r as boolean;
const prereviewOff = (on: boolean) => c.query("update public.feature_flags set enabled = $1 where key = 'supplier_product_prereview'", [!on]);

test("without a published agreement suppliers work as before; once published they must accept it", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  expect(await agreementOk(s.supplierId)).toBe(true);
  expect(await call(s.user, "current_agreement")).toBeNull();
  const owner = await trialOwner();
  const a = await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" });
  const b = await placeOrder(c, owner, product, s.cityId, { quantity: 2 });

  await expectError(call(s.user, "admin_publish_agreement", BODY), "ADMIN_ONLY");
  await expectError(call(admin, "admin_publish_agreement", "قصيرة"), "AGREEMENT_TEXT_INVALID");
  const v = await call(admin, "admin_publish_agreement", BODY);
  expect(v).toBeGreaterThan(0);
  expect((await c.query("select count(*) n from public.notifications where user_id = $1 and type = 'agreement_published'", [s.user])).rows[0].n).not.toBe("0");
  expect(await call(s.user, "current_agreement")).toMatchObject({ version: v, body: BODY, accepted: false });
  expect(await agreementOk(s.supplierId)).toBe(false);

  const draft = await completeProduct(c, s);
  await prereviewOff(true);
  try {
    await expectError(call(s.user, "publish_product", draft), "AGREEMENT_REQUIRED");
  } finally { await prereviewOff(false); }
  await expectError(call(s.user, "supplier_confirm_order", a.id, {}), "AGREEMENT_REQUIRED");
  // Cancelling stays possible while the agreement is not accepted.
  await call(s.user, "cancel_order", b.id, "cancelled", "نفدت الكمية");

  await expectError(call(s.user, "accept_agreement", v + 1), "AGREEMENT_OUTDATED");
  await call(s.user, "accept_agreement", v);
  expect(await call(s.user, "current_agreement")).toMatchObject({ version: v, accepted: true });
  await call(s.user, "supplier_confirm_order", a.id, {});
  await prereviewOff(true);
  try {
    await call(s.user, "publish_product", draft);
  } finally { await prereviewOff(false); }

  // A new version asks again.
  const v2 = await call(admin, "admin_publish_agreement", BODY + " (محدّثة)");
  expect(v2).toBeGreaterThan(v);
  expect(await agreementOk(s.supplierId)).toBe(false);
  expect(await call(admin, "admin_agreement_state")).toMatchObject({ current: { version: v2 }, accepted: 0 });
});

test("commission is recorded only when the admin turns it on, by category override or the global rate", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const off = await placeOrder(c, owner, product, s.cityId);
  expect((await c.query("select count(*) n from public.supplier_order_commissions where order_id = $1", [off.id])).rows[0].n).toBe("0");

  await expectError(call(s.user, "admin_save_commission", true, 5, "[]"), "ADMIN_ONLY");
  await expectError(call(admin, "admin_save_commission", true, 31, "[]"), "COMMISSION_INVALID");
  await call(admin, "admin_save_commission", true, 5, "[]");
  const global = await placeOrder(c, owner, product, s.cityId);
  const g = (await c.query("select pct, amount from public.supplier_order_commissions where order_id = $1", [global.id])).rows[0];
  expect(Number(g.pct)).toBe(5);
  expect(Number(g.amount)).toBe(Math.round(global.quote.items_total * 5 / 100));

  const cat = (await c.query("select category_id from public.supplier_products where id = $1", [product])).rows[0].category_id;
  await call(admin, "admin_save_commission", true, 5, JSON.stringify([{ category_id: cat, pct: 2.5 }]));
  expect(await call(admin, "admin_commission_state")).toMatchObject({ enabled: true, pct: 5, overrides: [{ category_id: cat, pct: 2.5 }] });
  const over = await placeOrder(c, owner, product, s.cityId);
  expect(Number((await c.query("select pct from public.supplier_order_commissions where order_id = $1", [over.id])).rows[0].pct)).toBe(2.5);

  // Neither party ever sees it.
  const view = await call(s.user, "order_view", over.id);
  expect(JSON.stringify(view)).not.toMatch(/commission/);
  expect(await q(s.user, "select * from public.supplier_order_commissions")).toEqual([]);
  expect(await q(owner, "select * from public.supplier_order_commissions")).toEqual([]);
});

test("an inactive city leaves new choices but keeps existing records", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const old = await placeOrder(c, owner, product, s.cityId);
  const name = (await c.query("select name_ar from public.cities where id = $1", [s.cityId])).rows[0].name_ar;

  await expectError(call(s.user, "admin_save_city", s.cityId, name, "Riyadh", null, false), "ADMIN_ONLY");
  await expectError(call(admin, "admin_save_city", null, name, "Dup", null, true), "CITY_EXISTS");
  await expectError(call(admin, "admin_save_city", null, "س", "X", null, true), "CITY_NAME_INVALID");
  await call(admin, "admin_save_city", s.cityId, name, "Riyadh", null, false);
  try {
    await expectError(as(c, owner, () => c.query("select public.quote_order($1, null, $2, 1, true, false, 'bank_transfer')", [product, s.cityId])), "CITY_NOT_SERVED");
    await expectError(startNegotiation(c, owner, product, s.cityId), "CITY_NOT_SERVED");
    expect((await call(owner, "order_view", old.id)).city).toBe(name);
    const all = await rows(admin, "admin_cities");
    expect(all.find((x: { id: number }) => x.id === s.cityId)).toMatchObject({ active: false });
  } finally {
    await call(admin, "admin_save_city", s.cityId, name, "Riyadh", null, true);
  }
  const added = await call(admin, "admin_save_city", null, `مدينة اختبار ${Date.now()}`, "Test", "الرياض", true);
  expect(added).toBeGreaterThan(0);
  await c.query("delete from public.cities where id = $1", [added]);
});

test("admins see the marketplace counters, lists and read-only details", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const o = await placeOrder(c, owner, product, s.cityId);
  await c.query("update public.supplier_orders set status_changed_at = now() - interval '3 days' where id = $1", [o.id]);
  const neg = await startNegotiation(c, owner, product, s.cityId);

  await expectError(call(owner, "admin_partner_counts"), "ADMIN_ONLY");
  const counts = await call(admin, "admin_partner_counts");
  expect(counts.open_orders).toBeGreaterThan(0);
  expect(counts.stale_orders).toBeGreaterThan(0);
  expect(counts.open_negotiations).toBeGreaterThan(0);
  expect(counts).toHaveProperty("open_complaints");
  expect(counts).toHaveProperty("open_reports");

  await expectError(rows(owner, "admin_partner_list", "orders", null, null, null, null), "ADMIN_ONLY");
  const orders = await rows(admin, "admin_partner_list", "orders", null, s.supplierId, null, null);
  expect(orders.map((x: { id: string }) => x.id)).toContain(o.id);
  expect(orders[0]).toMatchObject({ supplier_name: expect.any(String), owner_name: expect.any(String), city: expect.any(String) });
  const ref = (await c.query("select reference from public.supplier_orders where id = $1", [o.id])).rows[0].reference;
  expect((await rows(admin, "admin_partner_list", "orders", null, null, null, ref)).map((x: { id: string }) => x.id)).toEqual([o.id]);
  expect(await rows(admin, "admin_partner_list", "orders", "completed", s.supplierId, null, null)).toEqual([]);
  const negs = await rows(admin, "admin_partner_list", "negotiations", null, s.supplierId, s.cityId, null);
  expect(negs.map((x: { id: string }) => x.id)).toContain(neg);
  await expectError(rows(admin, "admin_partner_list", "bookings", null, null, null, null), "KIND_INVALID");

  expect((await call(admin, "order_view", o.id)).role).toBe("admin");
  expect((await call(admin, "negotiation_view", neg)).role).toBe("admin");
});

test("supplier performance is for admins and the supplier's own members only", async () => {
  const s = await payableSupplier(c);
  const other = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const a = await placeOrder(c, owner, product, s.cityId);
  const b = await placeOrder(c, owner, product, s.cityId, { quantity: 2 });
  await c.query("update public.supplier_orders set status = 'completed' where id = $1", [a.id]);
  await call(s.user, "cancel_order", b.id, "cancelled", "نفدت الكمية");

  const p = await call(admin, "supplier_performance", s.supplierId);
  expect(p).toMatchObject({ orders: 2, completed_pct: 50, supplier_cancel_pct: 50, complaints_open: 0, complaints_total: 0, reports: 0 });
  expect(p.rating).toMatchObject({ count: 0 });
  expect(p).toHaveProperty("median_first_reply_minutes");
  expect(await call(s.user, "supplier_performance", s.supplierId)).toMatchObject({ orders: 2 });
  await expectError(call(other.user, "supplier_performance", s.supplierId), "NOT_FOUND");
  await expectError(call(owner, "supplier_performance", s.supplierId), "NOT_FOUND");
});

test("governance functions are closed to anonymous callers", async () => {
  const fns = ["admin_publish_agreement", "current_agreement", "accept_agreement", "agreement_ok", "admin_agreement_state",
    "admin_save_commission", "admin_commission_state", "admin_save_city", "admin_cities", "admin_partner_counts",
    "admin_partner_list", "supplier_performance", "commission_record"];
  const r = await c.query(`select p.proname, has_function_privilege('anon', p.oid, 'execute') anon,
      has_function_privilege('authenticated', p.oid, 'execute') auth
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any($1)`, [fns]);
  expect(r.rows.map((x) => x.proname).sort()).toEqual([...fns].sort());
  expect(r.rows.filter((x) => x.anon)).toEqual([]);
  expect(r.rows.find((x) => x.proname === "commission_record").auth).toBe(false);
  for (const t of ["supplier_agreements", "supplier_order_commissions", "partner_commission_settings"]) {
    const g = await c.query("select has_table_privilege('anon', $1, 'select') a", [`public.${t}`]);
    expect(g.rows[0].a).toBe(false);
  }
});

// Final review fixes.
test("a quote issued before its city was switched off cannot become an order", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const id = await startNegotiation(c, owner, product, s.cityId);
  const quote = await call(s.user, "negotiation_accept", id);
  const co = (await q(owner, "select public.quote_checkout($1, 'bank_transfer') q", [quote]))[0].q;
  const name = (await c.query("select name_ar from public.cities where id = $1", [s.cityId])).rows[0].name_ar;
  await call(admin, "admin_save_city", s.cityId, name, "Riyadh", null, false);
  try {
    await expectError(q(owner, "select public.quote_checkout($1, 'bank_transfer') q", [quote]), "CITY_NOT_SERVED");
    await expectError(call(owner, "place_quote_order", { quote, method: "bank_transfer", address: "حي النرجس، شارع الأمير سلطان",
      note: null, expected_total: co.total, expected_deposit: co.deposit_amount }), "CITY_NOT_SERVED");
  } finally {
    await call(admin, "admin_save_city", s.cityId, name, "Riyadh", null, true);
  }
});

test("unhiding a product also needs the current agreement", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  await call(s.user, "set_product_visibility", product, true);
  await call(admin, "admin_publish_agreement", BODY);
  await expectError(call(s.user, "set_product_visibility", product, false), "AGREEMENT_REQUIRED");
  await call(s.user, "set_product_visibility", product, true).catch(() => undefined);
  const v = (await call(s.user, "current_agreement")).version;
  await call(s.user, "accept_agreement", v);
  await call(s.user, "set_product_visibility", product, false);
});

test("recorded commission follows the order's items and leaves cancelled orders and inactive categories' rates alone", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const cat = (await c.query("select category_id from public.supplier_products where id = $1", [product])).rows[0].category_id;
  const other = (await c.query("select id from public.supplier_categories where id <> $1 order by id limit 1", [cat])).rows[0].id;
  await call(admin, "admin_save_commission", true, 10, JSON.stringify([{ category_id: other, pct: 3 }]));
  await c.query("update public.supplier_categories set active = false where id = $1", [other]);
  try {
    await call(admin, "admin_save_commission", true, 10, "[]");
    expect((await call(admin, "admin_commission_state")).overrides).toEqual([{ category_id: other, pct: 3 }]);
  } finally {
    await c.query("update public.supplier_categories set active = true where id = $1", [other]);
  }
  const a = await placeOrder(c, owner, product, s.cityId, { method: "cash_on_delivery" });
  await call(s.user, "supplier_confirm_order", a.id, { unit_price: 300000 });
  const items = (await c.query("select items_total, discount_total from public.supplier_orders where id = $1", [a.id])).rows[0];
  const rec = (await c.query("select base, amount from public.supplier_order_commissions where order_id = $1", [a.id])).rows[0];
  expect(Number(rec.base)).toBe(Number(items.items_total) - Number(items.discount_total));
  expect(Number(rec.amount)).toBe(Math.round(Number(rec.base) / 10));
  const before = await call(admin, "admin_commission_state");
  await call(owner, "cancel_order", a.id, "cancelled", "غيرت رأيي");
  const after = await call(admin, "admin_commission_state");
  expect(Number(after.recorded_30d)).toBe(Number(before.recorded_30d) - Number(rec.amount));
});

test("reviews of a supplier are for its members and admins only, and acceptance state is internal", async () => {
  const s = await payableSupplier(c);
  const other = await payableSupplier(c);
  await expectError(rows(other.user, "supplier_reviews_for", s.supplierId), "NOT_FOUND");
  expect(await rows(s.user, "supplier_reviews_for", s.supplierId)).toEqual([]);
  expect(await rows(admin, "supplier_reviews_for", s.supplierId)).toEqual([]);
  const g = await c.query("select has_function_privilege('authenticated', 'public.agreement_ok(uuid)', 'execute') a");
  expect(g.rows[0].a).toBe(false);
});

test("a party's message is announced as a message, and admins hear of it", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const { id: order } = await placeOrder(c, owner, product, s.cityId);
  const k = await call(owner, "open_complaint", order, "damaged", "وصلت قطعة مكسورة من الجلسة");
  await call(admin, "admin_complaint_status", k, "in_review", null);
  await c.query("delete from public.notifications where type = 'complaint_update'");
  await call(s.user, "complaint_message", k, "سنرسل بديلاً");
  const r = await c.query("select user_id, payload from public.notifications where type = 'complaint_update' and channel = 'in_app'");
  const toOwner = r.rows.find((x) => x.user_id === owner);
  expect(toOwner.payload).toMatchObject({ event: "message", to: "owner" });
  expect(r.rows.some((x) => x.user_id === admin && x.payload.to === "admin")).toBe(true);
});
