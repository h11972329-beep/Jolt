import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError, makeAdmin } from "./helpers";
import { PRODUCT, approvedSupplier, area, completeProduct } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
});
afterAll(async () => c?.end());

type S = Awaited<ReturnType<typeof approvedSupplier>>;
const run = (user: string, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const benefit = async (s: S, id: string) => (await run(s.user, "select public.product_partner_benefit($1) b", [id]))[0].b;
const offer = (s: S, id: string, o: Record<string, unknown>) => run(s.user, "select public.save_offer(null, $1, $2) id", [id, o]).then((r) => r[0].id as string);
const later = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const cat = async () => (await c.query("select id from public.supplier_categories where slug = 'furniture'")).rows[0].id;

test("a subscriber price below the base price gives the badge and the documented saving", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  expect(await benefit(s, id)).toMatchObject({ badge: true, saving_amount: 80000, saving_pct: 16, up_to: false, labels: [] });
});

test("no base price means no saving and no badge", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { base_price: null, partner_price: 420000 });
  expect(await benefit(s, id)).toMatchObject({ badge: false, saving_amount: null });
  await offer(s, id, { kind: "percent", value: 10, ends_at: later(5) });
  expect(await benefit(s, id)).toMatchObject({ badge: false, saving_amount: null });
});

test("a live percent offer on the base price gives a real saving", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { partner_price: null });
  expect((await benefit(s, id)).badge).toBe(false);
  await offer(s, id, { kind: "percent", value: 10, ends_at: later(5) });
  expect(await benefit(s, id)).toMatchObject({ badge: true, saving_amount: 50000, saving_pct: 10 });
});

test("an offer that has ended gives no badge", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { partner_price: null });
  const o = await offer(s, id, { kind: "amount", value: 20000, ends_at: later(5) });
  await c.query("update public.partner_offers set starts_at = now() - interval '10 days', ends_at = now() - interval '1 day' where id = $1", [o]);
  expect((await benefit(s, id)).badge).toBe(false);
});

test("price offers cannot overlap and need an end date", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  await expectError(offer(s, id, { kind: "percent", value: 10 }), "ENDS_AT_REQUIRED");
  await expectError(offer(s, id, { kind: "percent", value: 95, ends_at: later(5) }), "BAD_OFFER");
  await expectError(offer(s, id, { kind: "special_price", value: 600000, ends_at: later(5) }), "BAD_OFFER");
  await offer(s, id, { kind: "percent", value: 10, ends_at: later(5) });
  await expectError(offer(s, id, { kind: "amount", value: 1000, ends_at: later(9) }), "OFFER_OVERLAP");
  await expectError(offer(s, id, { kind: "quantity", value: 5, value_kind: "percent", min_qty: 3 }), "OFFER_OVERLAP");
  await offer(s, id, { kind: "free_delivery" });
  await expectError(offer(s, id, { kind: "free_delivery" }), "OFFER_OVERLAP");
});

test("an offer cannot outlast the product's offer validity", async () => {
  const s = await approvedSupplier(c);
  const until = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const id = await completeProduct(c, s, { offer_valid_until: until });
  await expectError(offer(s, id, { kind: "percent", value: 10, ends_at: later(10) }), "BEYOND_VALIDITY");
});

test("free delivery counts only where the normal fee is above zero", async () => {
  const s = await approvedSupplier(c);
  await as(c, s.user, () => c.query("select public.set_supplier_areas($1)", [JSON.stringify([area(s.cityId, { delivery_fee: 0 })])]));
  const id = await completeProduct(c, s, { partner_price: null });
  await offer(s, id, { kind: "free_delivery" });
  expect(await benefit(s, id)).toMatchObject({ badge: false, labels: [] });
  await run(s.user, "select public.set_product_rates($1, $2, '[]')", [id, JSON.stringify([{ city_id: s.cityId, fee: 10000, lead_days_min: 1, lead_days_max: 2 }])]);
  expect(await benefit(s, id)).toMatchObject({ badge: true, labels: ["توصيل مجاني"] });
});

test("free installation needs the product to offer installation", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { partner_price: null });
  await expectError(offer(s, id, { kind: "free_installation" }), "NO_INSTALLATION");
  await run(s.user, "select public.save_product($1, $2)", [id, { ...PRODUCT, category_id: await cat(), partner_price: null, installation_available: true }]);
  await offer(s, id, { kind: "free_installation" });
  expect(await benefit(s, id)).toMatchObject({ badge: true, labels: ["تركيب مجاني"] });
});

test("a saving on some variants is shown as «up to»", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { partner_price: null });
  await run(s.user, "select public.save_product_variants($1, $2)", [id,
    JSON.stringify([{ name: "صغير", stock_status: "in_stock" }, { name: "كبير", base_price: 700000, partner_price: 560000, stock_status: "in_stock" }])]);
  expect(await benefit(s, id)).toMatchObject({ badge: true, saving_amount: 140000, saving_pct: 20, up_to: true });
});

test("a quantity offer is reported apart from the unit saving", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  await offer(s, id, { kind: "quantity", value: 10, value_kind: "percent", min_qty: 5 });
  expect(await benefit(s, id)).toMatchObject({ badge: true, saving_amount: 80000, quantity: { min_qty: 5, saving_amount: 42000 } });
});

test("an admin block or an admin-flagged offer removes the benefit", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { partner_price: null });
  const o = await offer(s, id, { kind: "percent", value: 10, ends_at: later(5) });
  await run(admin, "select public.admin_flag_offer($1, true, 'خصم غير حقيقي')", [o]);
  expect((await benefit(s, id)).badge).toBe(false);
  const id2 = await completeProduct(c, s);
  await expectError(run(admin, "select public.admin_set_badge_block($1, true, null)", [id2]), "NOTE_REQUIRED");
  await run(admin, "select public.admin_set_badge_block($1, true, 'السعر الأساسي غير واقعي')", [id2]);
  expect(await benefit(s, id2)).toMatchObject({ badge: false, blocked: true });
});

test("once the offer validity date passes, neither the partner price nor offers count", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  await c.query("update public.supplier_products set offer_valid_until = current_date - 1 where id = $1", [id]);
  expect(await benefit(s, id)).toMatchObject({ badge: false, expired: true });
});

test("another supplier's unpublished product reveals nothing", async () => {
  const a = await approvedSupplier(c);
  const b = await approvedSupplier(c);
  const id = await completeProduct(c, a);
  await expectError(run(b.user, "select public.product_partner_benefit($1)", [id]), "P0002");
  await expectError(run(b.user, "select * from public.product_cities($1)", [id]), "42501");
});
