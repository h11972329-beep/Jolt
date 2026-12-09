import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { completeProvider, createProperty, draftProvider } from "./fixtures";

let c: pg.Client;
let admin: string;
let hasStorage = false;
beforeAll(async () => {
  c = await db();
  admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  hasStorage = (await c.query("select to_regclass('storage.objects') is not null as ok")).rows[0].ok;
});
afterAll(async () => c?.end());

const review = (who: string, fn: string, id: string, decision: string, note: string | null = null) =>
  as(c, who, () => c.query(`select public.${fn}($1, $2, $3)`, [id, decision, note]));
const status = async (table: string, id: string) => (await c.query(`select status::text from public.${table} where id = $1`, [id])).rows[0].status;

async function approvedWithActiveService() {
  const p = await draftProvider(c);
  const s = await completeProvider(c, p);
  await as(c, p.user, () => c.query("select public.submit_provider()"));
  await review(admin, "admin_review_provider", p.providerId, "approve");
  await review(admin, "admin_review_service", s, "approve");
  return { ...p, serviceId: s };
}

test("providers cannot approve themselves, publish services or set review fields", async () => {
  const p = await draftProvider(c);
  await expectError(as(c, p.user, () => c.query("update public.service_providers set status = 'approved' where id = $1", [p.providerId])), "ADMIN_ONLY_FIELD");
  await expectError(as(c, p.user, () => c.query("update public.service_providers set submitted_at = now() where id = $1", [p.providerId])), "ADMIN_ONLY_FIELD");
  await expectError(as(c, p.user, () => c.query("update public.service_providers set review_note = 'x' where id = $1", [p.providerId])), "ADMIN_ONLY_FIELD");
  const cat = (await c.query("select id from public.service_categories limit 1")).rows[0].id;
  await expectError(as(c, p.user, () => c.query("insert into public.services (provider_id, category_id, name, price, status) values ($1, $2, 'خدمة', 100, 'active')", [p.providerId, cat])), "ADMIN_ONLY_FIELD");

  const a = await approvedWithActiveService();
  await as(c, a.user, () => c.query("update public.services set price = 45000 where id = $1", [a.serviceId]));
  expect(await status("services", a.serviceId)).toBe("active");
  await as(c, a.user, () => c.query("update public.services set name = 'آلة فشار' where id = $1", [a.serviceId]));
  expect(await status("services", a.serviceId)).toBe("pending_review");
  await expectError(as(c, a.user, () => c.query("update public.services set review_note = 'ok' where id = $1", [a.serviceId])), "ADMIN_ONLY_FIELD");
});

test("submit_provider requires the required parts and is mirrored by provider_completion", async () => {
  const user = await createUser(c, { role: "provider" });
  const { rows } = await as(c, user, () =>
    c.query("insert into public.service_providers (user_id, business_name, contact_phone) values ($1, 'م', '123') returning id", [user]));
  const id = rows[0].id;
  const completion = async () => (await as(c, user, () => c.query("select public.provider_completion($1) as v", [id]))).rows[0].v;
  expect(await completion()).toEqual({ business: false, coverage: false, payments: true, services: false, bank: false });
  await expectError(as(c, user, () => c.query("select public.submit_provider()")), "INCOMPLETE");

  const p = await draftProvider(c);
  await completeProvider(c, p);
  expect((await as(c, p.user, () => c.query("select public.provider_completion($1) as v", [p.providerId]))).rows[0].v)
    .toEqual({ business: true, coverage: true, payments: true, services: true, bank: false });
  await as(c, p.user, () => c.query("select public.submit_provider()"));
  expect((await c.query("select submitted_at from public.service_providers where id = $1", [p.providerId])).rows[0].submitted_at).not.toBeNull();
  expect((await c.query("select count(*)::int n from public.notifications where user_id = $1 and type = 'provider_submitted'", [p.user])).rows[0].n).toBe(1);
  const stranger = await createUser(c, { role: "provider" });
  expect((await as(c, stranger, () => c.query("select public.provider_completion($1) as v", [p.providerId]))).rows[0].v).toBeNull();
});

test("admin review moves providers and services only along allowed paths", async () => {
  const p = await draftProvider(c);
  const s = await completeProvider(c, p);
  await expectError(review(admin, "admin_review_provider", p.providerId, "approve"), "BAD_TRANSITION");
  await as(c, p.user, () => c.query("select public.submit_provider()"));
  await expectError(review(p.user, "admin_review_provider", p.providerId, "approve"), "NOT_FOUND");
  await expectError(review(admin, "admin_review_provider", p.providerId, "return"), "NOTE_REQUIRED");
  await review(admin, "admin_review_provider", p.providerId, "return", "أضف رقم السجل التجاري");
  const r = (await c.query("select submitted_at, review_note, status::text from public.service_providers where id = $1", [p.providerId])).rows[0];
  expect(r).toMatchObject({ submitted_at: null, review_note: "أضف رقم السجل التجاري", status: "pending" });
  await as(c, p.user, () => c.query("select public.submit_provider()"));
  await review(admin, "admin_review_provider", p.providerId, "approve");
  expect(await status("service_providers", p.providerId)).toBe("approved");

  await expectError(review(p.user, "admin_review_service", s, "approve"), "NOT_FOUND");
  await c.query("delete from public.service_images where service_id = $1", [s]);
  await expectError(review(admin, "admin_review_service", s, "approve"), "NO_IMAGES");
  await c.query("insert into public.service_images (service_id, path) values ($1, $2)", [s, `${s}/b.webp`]);
  await expectError(review(admin, "admin_review_service", s, "reject"), "NOTE_REQUIRED");
  await review(admin, "admin_review_service", s, "approve");
  expect(await status("services", s)).toBe("active");
  await expectError(review(admin, "admin_review_service", s, "approve"), "BAD_TRANSITION");

  await review(admin, "admin_review_provider", p.providerId, "suspend", "شكاوى متكررة");
  expect(await status("service_providers", p.providerId)).toBe("suspended");
  await review(admin, "admin_review_provider", p.providerId, "reinstate");
  expect(await status("service_providers", p.providerId)).toBe("approved");
  expect((await c.query("select count(*)::int n from public.notifications where user_id = $1 and type like 'provider_%'", [p.user])).rows[0].n).toBeGreaterThanOrEqual(5);

  const p2 = await draftProvider(c);
  const s2 = await completeProvider(c, p2);
  await expectError(review(admin, "admin_review_service", s2, "approve"), "BAD_TRANSITION");
  await review(admin, "admin_review_service", s2, "reject", "الصورة غير واضحة");
  expect((await c.query("select status::text, review_note from public.services where id = $1", [s2])).rows[0])
    .toEqual({ status: "inactive", review_note: "الصورة غير واضحة" });
  await as(c, p2.user, () => c.query("update public.services set status = 'pending_review' where id = $1", [s2]));
  expect(await status("services", s2)).toBe("pending_review");
});

test("providers see only their own coverage, services, images, availability and bank account", async () => {
  const a = await draftProvider(c);
  const sa = await completeProvider(c, a);
  await as(c, a.user, () => c.query("insert into public.service_availability (service_id) values ($1)", [sa]));
  await as(c, a.user, () => c.query(
    "insert into public.bank_accounts (holder_type, holder_id, bank_name, iban, beneficiary_name) values ('provider', $1, 'بنك', 'SA0380000000608010167519', 'مؤسسة')", [a.providerId]));
  const b = await draftProvider(c);
  const seen = await as(c, b.user, async () => ({
    providers: (await c.query("select 1 from public.service_providers where id = $1", [a.providerId])).rowCount,
    coverage: (await c.query("select 1 from public.provider_coverage where provider_id = $1", [a.providerId])).rowCount,
    services: (await c.query("select 1 from public.services where id = $1", [sa])).rowCount,
    images: (await c.query("select 1 from public.service_images where service_id = $1", [sa])).rowCount,
    availability: (await c.query("select 1 from public.service_availability where service_id = $1", [sa])).rowCount,
    bank: (await c.query("select 1 from public.bank_accounts where holder_id = $1", [a.providerId])).rowCount,
    update: (await c.query("update public.services set price = 1 where id = $1", [sa])).rowCount,
  }));
  expect(seen).toEqual({ providers: 0, coverage: 0, services: 0, images: 0, availability: 0, bank: 0, update: 0 });
  await expectDenied(as(c, b.user, () => c.query(
    "insert into public.provider_coverage (provider_id, city_id, travel_minutes) values ($1, $2, 30)", [a.providerId, a.cityId + 1])));
});

test("owners pick only active services in their city, and only on premium", async () => {
  const x = await approvedWithActiveService();
  const y = await draftProvider(c, "جدة");
  const sy = await completeProvider(c, y);
  await as(c, y.user, () => c.query("select public.submit_provider()"));
  await review(admin, "admin_review_provider", y.providerId, "approve");
  await review(admin, "admin_review_service", sy, "approve");
  const pending = await completeProvider(c, x);

  const owner = await createUser(c, { role: "owner" });
  const premium = (await c.query("select id from public.plans where key = 'premium'")).rows[0].id;
  const basic = (await c.query("select id from public.plans where key = 'basic'")).rows[0].id;
  await c.query("update public.users set selected_plan_id = $2 where id = $1", [owner, premium]);
  const prop = await createProperty(c, owner);

  const list = await as(c, owner, () => c.query("select * from public.services_for_property($1)", [prop]));
  const ids = list.rows.map((r) => r.service_id);
  expect(list.rows.find((r) => r.service_id === x.serviceId)?.enabled).toBe(false);
  expect(ids).not.toContain(sy);
  expect(ids).not.toContain(pending);
  expect(list.fields.map((f) => f.name)).not.toContain("business_name");
  expect(list.fields.map((f) => f.name)).not.toContain("contact_phone");
  expect(list.rows.find((r) => r.service_id === x.serviceId)).toMatchObject({ delivery_fee: "5000", travel_minutes: 40 });

  const pick = (who: string, svc: string, on = true) =>
    as(c, who, () => c.query("insert into public.property_services (property_id, service_id, enabled) values ($1, $2, $3) on conflict (property_id, service_id) do update set enabled = excluded.enabled", [prop, svc, on]));
  await pick(owner, x.serviceId);
  expect((await as(c, owner, () => c.query("select enabled from public.services_for_property($1) where service_id = $2", [prop, x.serviceId]))).rows[0].enabled).toBe(true);
  await expectError(pick(owner, sy), "NOT_IN_CITY");
  await expectError(pick(owner, pending), "SERVICE_UNAVAILABLE");
  await c.query("update public.users set selected_plan_id = $2 where id = $1", [owner, basic]);
  await expectError(pick(owner, x.serviceId), "PLAN_REQUIRED");
  await pick(owner, x.serviceId, false);

  const other = await createUser(c, { role: "owner" });
  expect((await as(c, other, () => c.query("select * from public.services_for_property($1)", [prop]))).rowCount).toBe(0);
  await expectDenied(pick(other, x.serviceId));
});

test("service-images objects are writable only by the service's provider", async () => {
  if (!hasStorage) return;
  const a = await draftProvider(c);
  const sa = await completeProvider(c, a);
  const b = await draftProvider(c);
  const can = async (who: string, name: string) => (await as(c, who, () => c.query("select public.can_write_service_object($1) as ok", [name]))).rows[0].ok;
  expect(await can(a.user, `${sa}/x.webp`)).toBe(true);
  expect(await can(b.user, `${sa}/x.webp`)).toBe(false);
  expect(await can(a.user, "not-a-uuid/x.webp")).toBe(false);
  expect(await can(admin, `${sa}/x.webp`)).toBe(true);
  await as(c, a.user, () => c.query("insert into storage.objects (bucket_id, name) values ('service-images', $1)", [`${sa}/x.webp`]));
  await expectDenied(as(c, b.user, () => c.query("insert into storage.objects (bucket_id, name) values ('service-images', $1)", [`${sa}/y.webp`])));
});

test("photo changes on a published service send it back to review, and paths stay in the service's folder", async () => {
  const a = await approvedWithActiveService();
  await as(c, a.user, () => c.query("insert into public.service_images (service_id, path) values ($1, $2)", [a.serviceId, `${a.serviceId}/new.webp`]));
  expect(await status("services", a.serviceId)).toBe("pending_review");
  await review(admin, "admin_review_service", a.serviceId, "approve");
  const img = (await c.query("select id from public.service_images where service_id = $1 limit 1", [a.serviceId])).rows[0].id;
  await as(c, a.user, () => c.query("delete from public.service_images where id = $1", [img]));
  expect(await status("services", a.serviceId)).toBe("pending_review");
  await expectError(as(c, a.user, () => c.query("insert into public.service_images (service_id, path) values ($1, $2)",
    [a.serviceId, "../property-images/x/y.webp"])), "service_images_path");
});

test("submit_provider refuses a suspended or already-submitted provider", async () => {
  const p = await draftProvider(c);
  await completeProvider(c, p);
  await as(c, p.user, () => c.query("select public.submit_provider()"));
  await expectError(as(c, p.user, () => c.query("select public.submit_provider()")), "BAD_TRANSITION");
  await review(admin, "admin_review_provider", p.providerId, "approve");
  await review(admin, "admin_review_provider", p.providerId, "suspend", "مخالفة الشروط");
  await expectError(as(c, p.user, () => c.query("select public.submit_provider()")), "BAD_TRANSITION");
  expect((await c.query("select review_note from public.service_providers where id = $1", [p.providerId])).rows[0].review_note).toBe("مخالفة الشروط");
});

test("admin approve re-checks completion", async () => {
  const p = await draftProvider(c);
  await completeProvider(c, p);
  await as(c, p.user, () => c.query("select public.submit_provider()"));
  await c.query("delete from public.provider_coverage where provider_id = $1", [p.providerId]);
  await expectError(review(admin, "admin_review_provider", p.providerId, "approve"), "INCOMPLETE");
  expect(await status("service_providers", p.providerId)).toBe("pending");
});

test("owner_is_premium answers only for yourself", async () => {
  const x = await approvedWithActiveService();
  const owner = await createUser(c, { role: "owner" });
  await c.query("update public.users set selected_plan_id = (select id from public.plans where key = 'premium') where id = $1", [owner]);
  const other = await createUser(c, { role: "owner" });
  const ask = async (who: string | null) => (await as(c, who, () => c.query("select public.owner_is_premium($1) as ok", [owner]))).rows[0].ok;
  expect(await ask(owner)).toBe(true);
  expect(await ask(other)).toBe(false);
  expect(await ask(admin)).toBe(true);
  await expectDenied(ask(null));
  await expectDenied(as(c, other, () => c.query("select public.owner_is_premium_internal($1)", [owner])));
  const prop = await createProperty(c, owner);
  await as(c, owner, () => c.query("insert into public.property_services (property_id, service_id) values ($1, $2)", [prop, x.serviceId]));
});

test("a provider cannot delete their own provider row", async () => {
  const p = await draftProvider(c);
  const del = await as(c, p.user, () => c.query("delete from public.service_providers where id = $1", [p.providerId]));
  expect(del.rowCount).toBe(0);
  const byAdmin = await as(c, admin, () => c.query("delete from public.service_providers where id = $1", [p.providerId]));
  expect(byAdmin.rowCount).toBe(1);
});
