import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError } from "./helpers";
import { activeTrial, approvedSupplier, expireSubscription, publishedProduct } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

type Row = Record<string, unknown> & { id: string };
const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const catalogue = async (user: string, city: number, extra: { cat?: number | null; q?: string | null; sort?: string } = {}) =>
  (await q(user, "select r from public.partner_catalogue($1, $2, $3, $4, 48, 0) r",
    [city, extra.cat ?? null, extra.q ?? null, extra.sort ?? "newest"])).map((x) => x.r as Row);
const ids = (rows: Row[]) => rows.map((r) => r.id);
const trialOwner = async () => { const o = await createUser(c, { role: "owner" }); await activeTrial(c, o); return o; };

test("an owner on a trial with partner_pricing sees published products of approved suppliers in their city", async () => {
  const s = await approvedSupplier(c);
  const id = await publishedProduct(c, s);
  const owner = await trialOwner();
  const row = (await catalogue(owner, s.cityId)).find((r) => r.id === id);
  expect(row).toBeDefined();
  expect(row!.supplier_name).toBe("مصنع الراحة");
  expect(Number(row!.sub_price)).toBe(420000);
  expect(Number(row!.delivery_fee)).toBe(15000);
  expect((row!.benefit as { badge: boolean }).badge).toBe(true);
  expect((await q(owner, "select public.has_partner_pricing() ok"))[0].ok).toBe(true);
});

test("no access without a live subscription or when the plan lacks partner_pricing", async () => {
  const s = await approvedSupplier(c);
  const stranger = await createUser(c, { role: "owner" });
  await expectError(catalogue(stranger, s.cityId), "NO_ACCESS");
  const expired = await createUser(c, { role: "owner" });
  await expireSubscription(c, expired);
  await expectError(catalogue(expired, s.cityId), "NO_ACCESS");
  const owner = await trialOwner();
  await q(s.admin, "select public.admin_set_plan_partner_pricing('premium', false)");
  try {
    await expectError(catalogue(owner, s.cityId), "NO_ACCESS");
    expect((await q(owner, "select public.has_partner_pricing() ok"))[0].ok).toBe(false);
  } finally {
    await q(s.admin, "select public.admin_set_plan_partner_pricing('premium', true)");
  }
});

test("draft, hidden, suspended-supplier and hidden-category products are invisible, also by direct id", async () => {
  const owner = await trialOwner();
  const s = await approvedSupplier(c);
  const { completeProduct } = await import("./fixtures");
  const draft = await completeProduct(c, s);
  const hidden = await publishedProduct(c, s);
  await q(s.user, "select public.set_product_visibility($1, true)", [hidden]);
  const s2 = await approvedSupplier(c);
  const suspended = await publishedProduct(c, s2);
  await q(s2.admin, "select public.admin_review_supplier($1, 'suspend', 'مخالفة')", [s2.supplierId]);
  const s3 = await approvedSupplier(c);
  const cat = (await c.query("insert into public.supplier_categories (name, slug, sort_order, active) values ('تصنيف ' || $1, $1, 99, true) returning id",
    [`tmp-${Date.now()}`])).rows[0].id;
  const hiddenCat = await publishedProduct(c, s3, { category_id: cat });
  await c.query("update public.supplier_categories set active = false where id = $1", [cat]);
  const listed = ids(await catalogue(owner, s.cityId));
  for (const id of [draft, hidden, suspended, hiddenCat]) {
    expect(listed).not.toContain(id);
    await expectError(q(owner, "select public.partner_product($1, $2)", [id, s.cityId]), "NOT_FOUND");
  }
});

test("only products serving the chosen city are listed", async () => {
  const s = await approvedSupplier(c);
  const id = await publishedProduct(c, s);
  const owner = await trialOwner();
  const other = (await c.query("select id from public.cities where id <> $1 order by id limit 1", [s.cityId])).rows[0].id;
  expect(ids(await catalogue(owner, other))).not.toContain(id);
});

test("price sort uses the lowest variant subscriber price", async () => {
  const s = await approvedSupplier(c);
  const a = await publishedProduct(c, s, { base_price: 50000, partner_price: null, name: "منتج أ للفرز" });
  const { completeProduct } = await import("./fixtures");
  const b = await completeProduct(c, s, { base_price: null, partner_price: null, price_type: "from", name: "منتج ب للفرز" });
  await q(s.user, "select public.save_product_variants($1, $2)",
    [b, JSON.stringify([{ name: "صغير", base_price: 30000, stock_status: "in_stock" }, { name: "كبير", base_price: 90000, stock_status: "in_stock" }])]);
  await c.query("update public.feature_flags set enabled = false where key = 'supplier_product_prereview'");
  try { await q(s.user, "select public.publish_product($1)", [b]); }
  finally { await c.query("update public.feature_flags set enabled = true where key = 'supplier_product_prereview'"); }
  const owner = await trialOwner();
  const rows = (await catalogue(owner, s.cityId, { sort: "price" })).filter((r) => [a, b].includes(r.id));
  expect(ids(rows)).toEqual([b, a]);
  expect(Number(rows[0].sub_price)).toBe(30000);
});

test("search matches name or brand", async () => {
  const s = await approvedSupplier(c);
  const brand = `ماركة${Date.now()}`;
  const id = await publishedProduct(c, s, { brand });
  const owner = await trialOwner();
  expect(ids(await catalogue(owner, s.cityId, { q: brand }))).toContain(id);
  expect(ids(await catalogue(owner, s.cityId, { q: "لا يوجد شيء بهذا الاسم" }))).not.toContain(id);
});

test("partner_product returns owner-safe data without review notes or supplier contact", async () => {
  const s = await approvedSupplier(c);
  const id = await publishedProduct(c, s);
  const owner = await trialOwner();
  const [{ p }] = await q(owner, "select public.partner_product($1, $2) p", [id, s.cityId]);
  const text = JSON.stringify(p);
  for (const k of ["review_note", "badge_note", "contact_phone", "\"email\"", "cr_number", "legal_name"]) expect(text).not.toContain(k);
  expect(p.product.name).toBe("جلسة خارجية 5 مقاعد");
  expect(p.images).toHaveLength(1);
  expect(p.supplier.trade_name).toBe("مصنع الراحة");
  const city = p.cities.find((x: { city_id: number }) => x.city_id === s.cityId);
  expect(Number(city.delivery_fee)).toBe(15000);
});

test("a view counts once per owner per day and not for admins or the supplier", async () => {
  const s = await approvedSupplier(c);
  const id = await publishedProduct(c, s);
  const owner = await trialOwner();
  await q(owner, "select public.record_product_view($1)", [id]);
  await q(owner, "select public.record_product_view($1)", [id]);
  await q(s.admin, "select public.record_product_view($1)", [id]);
  await q(s.user, "select public.record_product_view($1)", [id]);
  expect((await c.query("select count(*)::int n from public.product_views where product_id = $1", [id])).rows[0].n).toBe(1);
  const counts = await q(s.user, "select * from public.supplier_view_counts(30)");
  expect(Number(counts.find((r) => r.product_id === id)?.views)).toBe(1);
});

test("only an admin can switch a plan's partner_pricing", async () => {
  const s = await approvedSupplier(c);
  const owner = await trialOwner();
  await expectError(q(owner, "select public.admin_set_plan_partner_pricing('basic', false)"), "ADMIN_ONLY");
  const before = (await c.query("select features from public.plans where key = 'basic'")).rows[0].features;
  await q(s.admin, "select public.admin_set_plan_partner_pricing('basic', false)");
  const off = (await c.query("select features from public.plans where key = 'basic'")).rows[0].features;
  expect(off.partner_pricing).toBe(false);
  expect(off.services_marketplace).toBe(before.services_marketplace);
  await q(s.admin, "select public.admin_set_plan_partner_pricing('basic', true)");
  expect((await c.query("select features->>'partner_pricing' v from public.plans where key = 'basic'")).rows[0].v).toBe("true");
  await expectError(q(s.admin, "select public.admin_set_plan_partner_pricing('nope', true)"), "NOT_FOUND");
});

test("anon cannot call the catalogue RPCs", async () => {
  await expectDenied(q(null, "select public.partner_catalogue(1, null, null, 'newest', 24, 0)"));
  await expectDenied(q(null, "select public.partner_product(gen_random_uuid(), 1)"));
  await expectDenied(q(null, "select public.has_partner_pricing()"));
});

test("after offer_valid_until the partner price and offers stop applying in the catalogue and on the product page", async () => {
  const s = await approvedSupplier(c);
  const id = await publishedProduct(c, s, { base_price: 500000, partner_price: 420000 });
  await q(s.user, "select public.save_offer(null, $1, $2)", [id, { kind: "free_delivery" }]);
  await expireTerms(id, 3);
  const owner = await trialOwner();
  const row = (await catalogue(owner, s.cityId)).find((r) => r.id === id)!;
  expect(Number(row.sub_price)).toBe(500000);
  expect(row.free_delivery).toBe(false);
  const [{ p }] = await q(owner, "select public.partner_product($1, $2) p", [id, s.cityId]);
  expect(p.product.partner_price).toBeNull();
  expect(p.offers).toEqual([]);
  expect(p.benefit.badge).toBe(false);
});

test("after offer_valid_until variant partner prices stop applying too", async () => {
  const s = await approvedSupplier(c);
  const { completeProduct } = await import("./fixtures");
  const id = await completeProduct(c, s, { base_price: null, partner_price: null, price_type: "from" });
  await q(s.user, "select public.save_product_variants($1, $2)",
    [id, JSON.stringify([{ name: "صغير", base_price: 30000, partner_price: 25000, stock_status: "in_stock" }])]);
  await c.query("update public.feature_flags set enabled = false where key = 'supplier_product_prereview'");
  try { await q(s.user, "select public.publish_product($1)", [id]); }
  finally { await c.query("update public.feature_flags set enabled = true where key = 'supplier_product_prereview'"); }
  await expireTerms(id, 1);
  const owner = await trialOwner();
  expect(Number((await catalogue(owner, s.cityId)).find((r) => r.id === id)!.sub_price)).toBe(30000);
  const [{ p }] = await q(owner, "select public.partner_product($1, $2) p", [id, s.cityId]);
  expect(p.variants[0].partner_price).toBeNull();
});

// Sets offer_valid_until in the past as an old row would hold it; the save RPCs refuse past dates.
async function expireTerms(id: string, days: number) {
  await c.query("set session_replication_role = replica");
  try { await c.query("update public.supplier_products set offer_valid_until = current_date - $2::int where id = $1", [id, days]); }
  finally { await c.query("set session_replication_role = origin"); }
}
