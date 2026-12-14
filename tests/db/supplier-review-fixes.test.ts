import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, db, expectError } from "./helpers";
import { PRODUCT, SUPPLIER_PROFILE, approvedSupplier, completeProduct, draftSupplier, area, SUPPLIER_TERMS } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const q = (user: string, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const cat = async () => (await c.query("select id from public.supplier_categories where slug = 'furniture'")).rows[0].id as number;

test("lowering the price below a live amount offer is refused, and the saving never exceeds the price", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { base_price: 100000, partner_price: null });
  await q(s.user, "select public.save_offer(null, $1, $2)", [id, { kind: "amount", value: 90000, ends_at: day(10) }]);
  await expectError(q(s.user, "select public.save_product($1, $2)", [id, { ...PRODUCT, category_id: await cat(), base_price: 30000, partner_price: null }]),
    "OFFER_EXCEEDS_PRICE");
  await expectError(q(s.user, "select public.save_product_variants($1, $2)", [id, JSON.stringify([{ name: "صغير", base_price: 20000 }])]),
    "OFFER_EXCEEDS_PRICE");
  const [b] = await q(s.user, "select public.product_partner_benefit($1) b", [id]);
  expect(b.b.saving_amount).toBe(90000);
  expect(b.b.saving_pct).toBeLessThanOrEqual(100);
});

test("a supplier can still delete the photos of a product they deleted, and no one else can", async () => {
  const s = await approvedSupplier(c);
  const other = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  const path = `${s.supplierId}/${id}/a.webp`;
  await q(s.user, "select public.delete_product($1)", [id]);
  expect((await q(s.user, "select public.can_delete_supplier_object($1) ok", [path]))[0].ok).toBe(true);
  expect((await q(other.user, "select public.can_delete_supplier_object($1) ok", [path]))[0].ok).toBe(false);
});

test("an offer the admin flagged cannot be deleted, edited or replaced by the supplier", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  const [{ oid }] = await q(s.user, "select public.save_offer(null, $1, $2) oid", [id, { kind: "percent", value: 50, ends_at: day(10) }]);
  await q(s.admin, "select public.admin_flag_offer($1, true, 'خصم غير حقيقي')", [oid]);
  await expectError(q(s.user, "select public.delete_offer($1)", [oid]), "OFFER_FLAGGED");
  await expectError(q(s.user, "select public.save_offer($1, $2, $3)", [oid, id, { kind: "percent", value: 40, ends_at: day(10) }]), "OFFER_FLAGGED");
  await expectError(q(s.user, "select public.save_offer(null, $1, $2)", [id, { kind: "percent", value: 50, ends_at: day(10) }]), "OFFER_FLAGGED");
});

test("a published product cannot be stripped of what publishing requires, nor unhidden incomplete", async () => {
  const s = await approvedSupplier(c);
  await c.query("update public.feature_flags set enabled = false where key = 'supplier_product_prereview'");
  try {
    const id = await completeProduct(c, s);
    expect((await q(s.user, "select public.publish_product($1) st", [id]))[0].st).toBe("published");
    await expectError(q(s.user, "select public.save_product($1, $2)", [id, { name: "جلسة فقط" }]), "INCOMPLETE");
    await expectError(q(s.user, "select public.set_product_images($1, '{}')", [id]), "INCOMPLETE");
    await q(s.user, "select public.set_product_visibility($1, true)", [id]);
    await expectError(q(s.user, "select public.set_product_images($1, '{}')", [id]), "INCOMPLETE");
    await q(s.user, "select public.save_product($1, $2)", [id, { ...PRODUCT, category_id: await cat(), name: "جلسة خارجية معدّلة" }]);
    expect((await q(s.user, "select status from public.supplier_products where id = $1", [id]))[0].status).toBe("hidden");
  } finally {
    await c.query("update public.feature_flags set enabled = true where key = 'supplier_product_prereview'");
  }
});

test("the store cannot be edited while it is under review", async () => {
  const s = await draftSupplier(c);
  await q(s.user, "select public.set_supplier_areas($1)", [JSON.stringify([area(s.cityId)])]);
  await q(s.user, "select public.save_supplier_terms($1)", [SUPPLIER_TERMS]);
  await q(s.user, "select public.submit_supplier('v1')");
  await expectError(q(s.user, "select public.save_supplier_profile($1)", [{ ...SUPPLIER_PROFILE, main_city_id: s.cityId, cr_number: "9999999999" }]), "STORE_IN_REVIEW");
  await expectError(q(s.user, "select public.save_supplier_terms($1)", [SUPPLIER_TERMS]), "STORE_IN_REVIEW");
  await expectError(q(s.user, "select public.set_supplier_areas($1)", [JSON.stringify([area(s.cityId)])]), "STORE_IN_REVIEW");
  expect((await q(s.user, "select cr_number from public.suppliers where id = $1", [s.supplierId]))[0].cr_number).toBe(SUPPLIER_PROFILE.cr_number);
});
