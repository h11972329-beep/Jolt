import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { SUPPLIER_PROFILE, SUPPLIER_TERMS, approvedSupplier, area, draftSupplier } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
});
afterAll(async () => c?.end());

const q1 = async (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);

test("saving the profile creates the supplier with the caller as its owner member", async () => {
  const s = await draftSupplier(c);
  const rows = await q1(s.user, "select s.status, s.trade_name, m.member_role from public.suppliers s join public.supplier_users m on m.supplier_id = s.id");
  expect(rows).toEqual([{ status: "draft", trade_name: "مصنع الراحة", member_role: "owner" }]);
  expect((await q1(s.user, "select public.my_supplier_id() id"))[0].id).toBe(s.supplierId);
});

test("only a supplier account can open a store", async () => {
  const owner = await createUser(c, { role: "owner" });
  await expectDenied(as(c, owner, () => c.query("select public.save_supplier_profile($1)", [{ ...SUPPLIER_PROFILE, main_city_id: 1 }])));
  await expectDenied(as(c, admin, () => c.query("select public.save_supplier_profile($1)", [{ ...SUPPLIER_PROFILE, main_city_id: 1 }])));
});

test("profile rules are enforced by the database", async () => {
  const s = await draftSupplier(c);
  const bad = async (patch: Record<string, unknown>) =>
    expectError(as(c, s.user, () => c.query("select public.save_supplier_profile($1)", [{ ...SUPPLIER_PROFILE, main_city_id: s.cityId, ...patch }])), "23514");
  await bad({ cr_number: "12345" });
  await bad({ vat_number: "123456789012345" });
  await bad({ contact_phone: "12345" });
  await bad({ about: "قصير" });
  await bad({ trade_name: "x" });
  await as(c, s.user, () => c.query("select public.save_supplier_profile($1)", [{ ...SUPPLIER_PROFILE, main_city_id: s.cityId, vat_number: "300000000000003" }]));
});

test("a supplier cannot see or change another supplier's store", async () => {
  const a = await draftSupplier(c);
  const b = await draftSupplier(c);
  await as(c, a.user, () => c.query("select public.set_supplier_areas($1)", [JSON.stringify([area(a.cityId)])]));
  expect(await q1(b.user, "select id from public.suppliers where id = $1", [a.supplierId])).toEqual([]);
  expect(await q1(b.user, "select 1 from public.supplier_service_areas where supplier_id = $1", [a.supplierId])).toEqual([]);
  expect(await q1(b.user, "select 1 from public.supplier_users where supplier_id = $1", [a.supplierId])).toEqual([]);
  await expectDenied(as(c, b.user, () => c.query("update public.suppliers set about = 'x' where id = $1", [a.supplierId])));
  await expectDenied(as(c, b.user, () => c.query("insert into public.supplier_service_areas (supplier_id, city_id) values ($1, $2)", [a.supplierId, b.cityId])));
  await expectDenied(q1(null, "select 1 from public.suppliers"));
  await expectDenied(q1(null, "select 1 from public.supplier_categories"));
});

test("a supplier cannot approve itself by a direct update", async () => {
  const s = await draftSupplier(c);
  await expectDenied(as(c, s.user, () => c.query("update public.suppliers set status = 'approved' where id = $1", [s.supplierId])));
  await expectDenied(as(c, s.user, () => c.query("select public.admin_review_supplier($1, 'approve', null)", [s.supplierId])));
  expect((await c.query("select status from public.suppliers where id = $1", [s.supplierId])).rows[0].status).toBe("draft");
});

test("service areas are validated and replaced as a whole", async () => {
  const s = await draftSupplier(c);
  const jeddah = (await c.query("select id from public.cities where name_ar = 'جدة'")).rows[0].id;
  const set = (rows: unknown[]) => as(c, s.user, () => c.query("select public.set_supplier_areas($1)", [JSON.stringify(rows)]));
  await expectError(set([area(s.cityId, { lead_days_min: 5, lead_days_max: 2 })]), "23514");
  await expectError(set([area(s.cityId, { delivery_fee: -1 })]), "23514");
  await expectError(set([area(s.cityId), area(s.cityId)]), "DUPLICATE_CITY");
  await expectError(set([]), "AREAS_REQUIRED");
  await set([area(s.cityId), area(jeddah, { installation_available: false, installation_fee: 0 })]);
  await set([area(jeddah)]);
  expect((await q1(s.user, "select city_id from public.supplier_service_areas")).map((r) => r.city_id)).toEqual([jeddah]);
});

test("submitting needs areas, terms and the agreement, and tells admins", async () => {
  const s = await draftSupplier(c);
  expect((await q1(s.user, "select public.supplier_missing() m"))[0].m).toEqual(["areas", "terms"]);
  await expectError(as(c, s.user, () => c.query("select public.submit_supplier('v1')")), "INCOMPLETE");
  await as(c, s.user, async () => {
    await c.query("select public.set_supplier_areas($1)", [JSON.stringify([area(s.cityId)])]);
    await c.query("select public.save_supplier_terms($1)", [SUPPLIER_TERMS]);
  });
  expect((await q1(s.user, "select public.supplier_missing() m"))[0].m).toEqual([]);
  await expectError(as(c, s.user, () => c.query("select public.submit_supplier(null)")), "AGREEMENT_REQUIRED");
  await as(c, s.user, () => c.query("select public.submit_supplier('v1')"));
  const row = (await c.query("select status, agreement_version, agreement_accepted_at is not null accepted from public.suppliers where id = $1", [s.supplierId])).rows[0];
  expect(row).toEqual({ status: "pending_review", agreement_version: "v1", accepted: true });
  const n = await c.query("select channel from public.notifications where user_id = $1 and type = 'supplier_submitted' and payload->>'supplier_id' = $2", [admin, s.supplierId]);
  expect(n.rows).toEqual([{ channel: "in_app" }]);
  await expectError(as(c, s.user, () => c.query("select public.submit_supplier('v1')")), "BAD_TRANSITION");
});

test("admin decisions follow the lifecycle and notify the supplier by app and email", async () => {
  const s = await approvedSupplier(c);
  const review = (d: string, note: string | null) => as(c, admin, () => c.query("select public.admin_review_supplier($1, $2, $3)", [s.supplierId, d, note]));
  await expectError(review("suspend", null), "NOTE_REQUIRED");
  await expectError(review("reinstate", null), "BAD_TRANSITION");
  await review("suspend", "صور مضللة");
  await review("reinstate", null);
  const status = (await c.query("select status from public.suppliers where id = $1", [s.supplierId])).rows[0].status;
  expect(status).toBe("approved");
  const n = await c.query("select type, channel from public.notifications where user_id = $1 and type like 'supplier_%' order by created_at, channel desc", [s.user]);
  expect(n.rows).toEqual([
    { type: "supplier_approve", channel: "in_app" }, { type: "supplier_approve", channel: "email" },
    { type: "supplier_suspend", channel: "in_app" }, { type: "supplier_suspend", channel: "email" },
    { type: "supplier_reinstate", channel: "in_app" }, { type: "supplier_reinstate", channel: "email" },
  ]);
});

test("returning a submission needs a note and lets the supplier resubmit", async () => {
  const s = await draftSupplier(c);
  await as(c, s.user, async () => {
    await c.query("select public.set_supplier_areas($1)", [JSON.stringify([area(s.cityId)])]);
    await c.query("select public.save_supplier_terms($1)", [SUPPLIER_TERMS]);
    await c.query("select public.submit_supplier('v1')");
  });
  await expectError(as(c, admin, () => c.query("select public.admin_review_supplier($1, 'return', '')", [s.supplierId])), "NOTE_REQUIRED");
  await as(c, admin, () => c.query("select public.admin_review_supplier($1, 'return', 'أضف السجل التجاري الصحيح')", [s.supplierId]));
  expect((await q1(s.user, "select status, review_note from public.suppliers"))[0]).toEqual({ status: "returned", review_note: "أضف السجل التجاري الصحيح" });
  await as(c, s.user, () => c.query("select public.submit_supplier('v1')"));
});

test("identity fields stay locked after approval while the rest stays editable", async () => {
  const s = await approvedSupplier(c);
  await as(c, s.user, () => c.query("select public.save_supplier_profile($1)", [{
    ...SUPPLIER_PROFILE, main_city_id: s.cityId, trade_name: "اسم آخر", legal_name: "شركة أخرى", cr_number: "2020999999",
    vat_number: "300000000000003", about: "نبذة جديدة عن المصنع ومنتجاته الخارجية.",
  }]));
  const row = (await c.query("select trade_name, legal_name, cr_number, vat_number, about from public.suppliers where id = $1", [s.supplierId])).rows[0];
  expect(row).toEqual({ trade_name: "مصنع الراحة", legal_name: "شركة الراحة للأثاث", cr_number: "1010123456", vat_number: null,
    about: "نبذة جديدة عن المصنع ومنتجاته الخارجية." });
});

test("the ten categories are seeded in order and visible to signed-in users", async () => {
  const s = await draftSupplier(c);
  const rows = await q1(s.user, "select name from public.supplier_categories order by sort_order");
  expect(rows.map((r) => r.name)).toEqual([
    "الأثاث والجلسات", "الأجهزة الكهربائية", "المكيفات والتبريد", "الشاشات والإلكترونيات", "مستلزمات المطابخ",
    "المفروشات والضيافة", "المسابح ومعداتها", "التجهيزات الخارجية", "الصيانة وقطع الغيار", "مستلزمات تشغيل الشاليهات",
  ]);
  await expectDenied(as(c, s.user, () => c.query("insert into public.supplier_categories (name, slug, sort_order) values ('x', 'x', 99)")));
});
