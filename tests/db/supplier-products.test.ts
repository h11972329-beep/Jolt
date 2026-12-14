import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { PRODUCT, approvedSupplier, completeProduct, draftSupplier } from "./fixtures";

let c: pg.Client;
let admin: string;
let hasStorage = false;
beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  hasStorage = (await c.query("select to_regclass('storage.objects') is not null as ok")).rows[0].ok;
});
afterAll(async () => {
  await c.query("update public.feature_flags set enabled = true where key = 'supplier_product_prereview'");
  await c?.end();
});

const run = (user: string, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const status = async (id: string) => (await c.query("select status from public.supplier_products where id = $1", [id])).rows[0].status;
const cat = async () => (await c.query("select id from public.supplier_categories where slug = 'furniture'")).rows[0].id;

test("a new product starts as a draft with the store's default terms", async () => {
  const s = await approvedSupplier(c);
  const id = (await run(s.user, "select public.save_product(null, $1) id", [{ name: "طاولة خارجية" }]))[0].id;
  const row = (await run(s.user, "select status, warranty, sale_terms, return_policy from public.supplier_products where id = $1", [id]))[0];
  expect(row).toEqual({ status: "draft", warranty: "سنتان على الهيكل", sale_terms: "يُسلَّم المنتج بعد تأكيد الطلب والتحويل.",
    return_policy: "يُسترجع خلال 7 أيام إن لم يُستخدم." });
});

test("the missing list names exactly what blocks publishing", async () => {
  const s = await approvedSupplier(c);
  const id = (await run(s.user, "select public.save_product(null, $1) id", [{ name: "طاولة خارجية" }]))[0].id;
  expect((await run(s.user, "select public.product_missing($1) m", [id]))[0].m).toEqual(["category", "description", "photos", "price", "stock"]);
  await expectError(run(s.user, "select public.publish_product($1)", [id]), "INCOMPLETE");
  const full = await completeProduct(c, s);
  expect((await run(s.user, "select public.product_missing($1) m", [full]))[0].m).toEqual([]);
});

test("a product serving no city cannot publish", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { excluded_city_ids: [s.cityId] });
  expect((await run(s.user, "select public.product_missing($1) m", [id]))[0].m).toEqual(["cities"]);
});

test("a supplier that is not approved cannot publish", async () => {
  const s = await draftSupplier(c);
  const id = await completeProduct(c, s);
  expect((await run(s.user, "select public.product_missing($1) m", [id]))[0].m).toContain("supplier_not_approved");
  await expectError(run(s.user, "select public.publish_product($1)", [id]), "SUPPLIER_NOT_APPROVED");
});

test("with pre-review on, publishing waits for the admin, who is told", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  expect((await run(s.user, "select public.publish_product($1) r", [id]))[0].r).toBe("pending_review");
  const n = await c.query("select 1 from public.notifications where user_id = $1 and type = 'product_submitted' and payload->>'product_id' = $2", [admin, id]);
  expect(n.rowCount).toBe(1);
  await expectError(run(admin, "select public.admin_review_product($1, 'reject', null)", [id]), "NOTE_REQUIRED");
  await run(admin, "select public.admin_review_product($1, 'approve', null)", [id]);
  expect(await status(id)).toBe("published");
  const mine = await c.query("select channel from public.notifications where user_id = $1 and type = 'product_approved' order by channel desc", [s.user]);
  expect(mine.rows.map((r) => r.channel)).toEqual(["in_app", "email"]);
});

test("with pre-review off, publishing is immediate and the admin can suspend afterwards", async () => {
  await c.query("update public.feature_flags set enabled = false where key = 'supplier_product_prereview'");
  try {
    const s = await approvedSupplier(c);
    const id = await completeProduct(c, s);
    expect((await run(s.user, "select public.publish_product($1) r", [id]))[0].r).toBe("published");
    await run(admin, "select public.admin_review_product($1, 'suspend', 'صور غير مطابقة')", [id]);
    expect(await status(id)).toBe("suspended");
    await expectError(run(s.user, "select public.set_product_visibility($1, false)", [id]), "BAD_TRANSITION");
  } finally {
    await c.query("update public.feature_flags set enabled = true where key = 'supplier_product_prereview'");
  }
});

test("a published product can be hidden and shown again", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  await run(s.user, "select public.publish_product($1)", [id]);
  await run(admin, "select public.admin_review_product($1, 'approve', null)", [id]);
  await run(s.user, "select public.set_product_visibility($1, true)", [id]);
  expect(await status(id)).toBe("hidden");
  await run(s.user, "select public.set_product_visibility($1, false)", [id]);
  expect(await status(id)).toBe("published");
});

test("a supplier cannot read or change another supplier's products", async () => {
  const a = await approvedSupplier(c);
  const b = await approvedSupplier(c);
  const id = await completeProduct(c, a);
  expect(await run(b.user, "select 1 from public.supplier_products where id = $1", [id])).toEqual([]);
  expect(await run(b.user, "select 1 from public.product_images where product_id = $1", [id])).toEqual([]);
  expect(await run(b.user, "select 1 from public.product_inventory where product_id = $1", [id])).toEqual([]);
  await expectDenied(run(b.user, "select public.save_product($1, $2)", [id, { name: "اختراق" }]));
  await expectDenied(run(b.user, "select public.set_product_images($1, $2)", [id, [`${b.supplierId}/${id}/x.webp`]]));
  await expectDenied(run(b.user, "select public.save_product_variants($1, '[]')", [id]));
  await expectDenied(run(b.user, "select public.set_product_rates($1, '[]', '[]')", [id]));
  await expectDenied(run(b.user, "select public.save_offer(null, $1, $2)", [id, { kind: "free_delivery" }]));
  await expectDenied(run(b.user, "select public.publish_product($1)", [id]));
  await expectDenied(run(b.user, "select public.delete_product($1)", [id]));
  await expectDenied(run(b.user, "update public.supplier_products set name = 'x' where id = $1", [id]));
  await expectDenied(run(b.user, "insert into public.partner_offers (product_id, kind) values ($1, 'free_delivery')", [id]));
  if (hasStorage) {
    await run(a.user, "insert into storage.objects (bucket_id, name) values ('supplier-media', $1)", [`${a.supplierId}/${id}/b.webp`]);
    await expectDenied(run(b.user, "insert into storage.objects (bucket_id, name) values ('supplier-media', $1)", [`${a.supplierId}/${id}/c.webp`]));
    await expectDenied(run(b.user, "insert into storage.objects (bucket_id, name) values ('supplier-media', $1)", [`${b.supplierId}/${id}/c.webp`]));
    await run(b.user, "insert into storage.objects (bucket_id, name) values ('supplier-media', $1)", [`${b.supplierId}/logo/l.webp`]);
  }
  expect(await status(id)).toBe("draft");
});

test("status and badge columns cannot be forged by a direct update", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  await expectDenied(run(s.user, "update public.supplier_products set status = 'published' where id = $1", [id]));
  await expectDenied(run(s.user, "update public.supplier_products set badge_blocked = false where id = $1", [id]));
  await expectDenied(run(s.user, "select public.admin_review_product($1, 'approve', null)", [id]));
  await expectDenied(run(s.user, "select public.admin_set_badge_block($1, false, null)", [id]));
});

test("the subscriber price must be below the base price, on the product and on each variant", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  await expectError(run(s.user, "select public.save_product($1, $2)", [id, { ...PRODUCT, category_id: await cat(), partner_price: 500000 }]), "PARTNER_NOT_BELOW_BASE");
  await expectError(run(s.user, "select public.save_product_variants($1, $2)", [id,
    JSON.stringify([{ name: "رمادي", partner_price: 600000, stock_status: "in_stock" }])]), "PARTNER_NOT_BELOW_BASE");
  await run(s.user, "select public.save_product_variants($1, $2)", [id,
    JSON.stringify([{ name: "رمادي", partner_price: 400000, stock_status: "in_stock" }, { name: "بيج", base_price: 550000, stock_status: "low", quantity: 3 }])]);
  expect((await run(s.user, "select name, stock_status from public.product_variants v join public.product_inventory i on i.variant_id = v.id where v.product_id = $1 order by v.sort_order", [id])))
    .toEqual([{ name: "رمادي", stock_status: "in_stock" }, { name: "بيج", stock_status: "low" }]);
});

test("a quantity of zero forces out of stock", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { quantity: 0, stock_status: "in_stock" });
  expect((await run(s.user, "select stock_status from public.product_inventory where product_id = $1 and variant_id is null", [id]))[0].stock_status).toBe("out");
});

test("price changes are recorded in the price history", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  await run(s.user, "select public.save_product($1, $2)", [id, { ...PRODUCT, category_id: await cat(), partner_price: 400000 }]);
  const h = await run(s.user, "select field, old_value, new_value from public.product_price_history where product_id = $1 and field = 'partner_price'", [id]);
  expect(h).toContainEqual({ field: "partner_price", old_value: "420000", new_value: "400000" });
});

test("product rates cannot enable what the city does not offer", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s, { installation_available: true });
  const jeddah = (await c.query("select id from public.cities where name_ar = 'جدة'")).rows[0].id;
  await expectError(run(s.user, "select public.set_product_rates($1, $2, '[]')", [id, JSON.stringify([{ city_id: jeddah, fee: 1000, lead_days_min: 1, lead_days_max: 2 }])]), "CITY_NOT_SERVED");
  await run(s.user, "select public.set_product_rates($1, $2, $3)", [id,
    JSON.stringify([{ city_id: s.cityId, fee: 20000, lead_days_min: 1, lead_days_max: 3 }]), JSON.stringify([{ city_id: s.cityId, available: false, fee: 0 }])]);
  expect((await run(s.user, "select fee from public.supplier_shipping_rates where product_id = $1", [id]))[0].fee).toBe("20000");
});

test("deleting a product returns its storage paths and removes its rows", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  const paths = (await run(s.user, "select public.delete_product($1) p", [id]))[0].p;
  expect(paths).toEqual([`${s.supplierId}/${id}/a.webp`]);
  expect((await c.query("select 1 from public.supplier_products where id = $1", [id])).rowCount).toBe(0);
});

test("photos are limited to ten, must sit under the product's folder, and the first is the cover", async () => {
  const s = await approvedSupplier(c);
  const id = await completeProduct(c, s);
  const p = (n: number) => `${s.supplierId}/${id}/${n}.webp`;
  await expectError(run(s.user, "select public.set_product_images($1, $2)", [id, Array.from({ length: 11 }, (_, i) => p(i))]), "TOO_MANY_PHOTOS");
  await expectError(run(s.user, "select public.set_product_images($1, $2)", [id, [`${s.supplierId}/other/x.webp`]]), "BAD_PATH");
  await run(s.user, "select public.set_product_images($1, $2)", [id, [p(2), p(1)]]);
  expect(await run(s.user, "select path, is_cover from public.product_images where product_id = $1 order by sort_order", [id]))
    .toEqual([{ path: p(2), is_cover: true }, { path: p(1), is_cover: false }]);
});
