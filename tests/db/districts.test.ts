import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError, makeAdmin } from "./helpers";
import { createProperty, draftProvider, premiumOwnerWithEnabledService } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => { c = await db(); admin = await createUser(c, { role: "owner" }); await makeAdmin(c, admin); });
afterAll(async () => {
  await c.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  await c?.end();
});

let n = 0;
const uniq = (s: string) => `${s} ${Date.now() % 100000}-${n++}`;
const city = async (name: string) => (await c.query("select id from public.cities where name_ar = $1", [name])).rows[0].id as number;
const saveDistrict = (who: string, id: number | null, cityId: number, name: string, active = true) =>
  as(c, who, async () => (await c.query("select public.admin_save_district($1, $2, $3, $4) r", [id, cityId, name, active])).rows[0].r as number);
const setDistrict = (who: string, prop: string, district: number | null, cityId?: number) =>
  as(c, who, () => c.query("update public.properties set district_id = $2, city_id = coalesce($3, city_id) where id = $1", [prop, district, cityId ?? null]));
const rate = (who: string, provider: string, district: number, fee: number, minutes: number) =>
  as(c, who, () => c.query(
    "insert into public.provider_district_rates (provider_id, district_id, delivery_fee, travel_minutes) values ($1, $2, $3, $4)",
    [provider, district, fee, minutes]));

test("admins manage districts per city; names are checked and unique within the city", async () => {
  const riyadh = await city("الرياض");
  const name = uniq("حي الياسمين");
  const user = await createUser(c, { role: "owner" });
  await expectError(saveDistrict(user, null, riyadh, name), "ADMIN_ONLY");
  await expectError(saveDistrict(admin, null, riyadh, "ح"), "DISTRICT_NAME_INVALID");
  const id = await saveDistrict(admin, null, riyadh, name);
  await expectError(saveDistrict(admin, null, riyadh, name), "DISTRICT_EXISTS");
  expect(await saveDistrict(admin, null, await city("جدة"), name)).not.toBe(id); // same name, another city
  expect(await saveDistrict(admin, id, riyadh, `${name} الشمالي`, false)).toBe(id);
  await expectError(saveDistrict(admin, 999999, riyadh, uniq("حي")), "NOT_FOUND");
  const visible = await as(c, null, async () => (await c.query("select id from public.districts where id = $1", [id])).rows);
  expect(visible).toHaveLength(1); // reference data, readable before signing in
  await expectError(as(c, user, () => c.query("insert into public.districts (city_id, name_ar) values ($1, 'حي')", [riyadh])), "permission denied");
});

test("a chalet's district must be an active district of its city", async () => {
  const riyadh = await city("الرياض");
  const owner = await createUser(c, { role: "owner" });
  const prop = await createProperty(c, owner);
  const here = await saveDistrict(admin, null, riyadh, uniq("حي الملقا"));
  const there = await saveDistrict(admin, null, await city("جدة"), uniq("حي الروضة"));
  const off = await saveDistrict(admin, null, riyadh, uniq("حي مغلق"), false);
  await setDistrict(owner, prop, here);
  await expectError(setDistrict(owner, prop, there), "DISTRICT_INVALID");
  await expectError(setDistrict(owner, prop, off), "DISTRICT_INVALID");
  await expectError(setDistrict(owner, prop, here, await city("جدة")), "DISTRICT_INVALID"); // city moved, district left behind
  await setDistrict(owner, prop, null);
  // A district switched off later stays on the chalet.
  await setDistrict(owner, prop, here);
  await saveDistrict(admin, here, riyadh, (await c.query("select name_ar from public.districts where id = $1", [here])).rows[0].name_ar, false);
  await as(c, owner, () => c.query("update public.properties set name = 'شاليه الحي' where id = $1", [prop]));
});

test("providers price districts only in cities they cover, and only for themselves", async () => {
  const p = await draftProvider(c);
  const other = await draftProvider(c);
  await as(c, p.user, () => c.query("insert into public.provider_coverage (provider_id, city_id, delivery_fee, travel_minutes) values ($1, $2, 5000, 40)", [p.providerId, p.cityId]));
  const inCity = await saveDistrict(admin, null, p.cityId, uniq("حي العارض"));
  const elsewhere = await saveDistrict(admin, null, await city("جدة"), uniq("حي الشاطئ"));
  await rate(p.user, p.providerId, inCity, 2000, 20);
  await expectError(rate(p.user, p.providerId, elsewhere, 2000, 20), "DISTRICT_INVALID");
  await expectError(rate(other.user, p.providerId, inCity, 0, 5), "row-level security");
  await expectError(rate(p.user, p.providerId, inCity, 2000, 0), "check constraint");
  const seen = await as(c, other.user, async () => (await c.query("select * from public.provider_district_rates where provider_id = $1", [p.providerId])).rows);
  expect(seen).toHaveLength(0);
  // Dropping the city drops its district prices.
  await as(c, p.user, () => c.query("delete from public.provider_coverage where provider_id = $1", [p.providerId]));
  expect((await c.query("select count(*) n from public.provider_district_rates where provider_id = $1", [p.providerId])).rows[0].n).toBe("0");
});

test("owners and guests see the district's fee and time, else the city's", async () => {
  const m = await premiumOwnerWithEnabledService(c);
  const d = await saveDistrict(admin, null, m.provider.cityId, uniq("حي النرجس"));
  const pick = (fn: string, who: string | null) => async () => (await as(c, who, () => c.query(
    `select delivery_fee, travel_minutes from public.${fn}($1) where service_id = $2`, [m.prop, m.serviceId]))).rows[0];
  const guest = pick("guest_services", null);
  const owner = pick("services_for_property", m.owner); // lists every covering provider's service, so pick ours
  expect(await guest()).toMatchObject({ delivery_fee: "5000", travel_minutes: 40 });

  await setDistrict(m.owner, m.prop, d);
  expect(await guest()).toMatchObject({ delivery_fee: "5000", travel_minutes: 40 }); // no district price yet
  await rate(m.provider.user, m.provider.providerId, d, 1500, 15);
  expect(await guest()).toMatchObject({ delivery_fee: "1500", travel_minutes: 15 });
  expect(await owner()).toMatchObject({ delivery_fee: "1500", travel_minutes: 15 });
  // order_context is internal (the guest's order goes through place_service_order), so it runs as the server here.
  const ctx = (await c.query(
    "select public.order_context($1, $2, now() + interval '1 day', 'cash', '0500000000', null, false) r", [m.prop, m.serviceId])).rows[0].r;
  expect(ctx).toMatchObject({ delivery_fee: 1500, travel_minutes: 15 });

  const name = (await c.query("select name_ar from public.districts where id = $1", [d])).rows[0].name_ar;
  await saveDistrict(admin, d, m.provider.cityId, name, false);
  expect(await guest()).toMatchObject({ delivery_fee: "5000", travel_minutes: 40 }); // switched off: back to the city
});

test("admins list a city's districts with how many chalets and providers use each", async () => {
  const riyadh = await city("الرياض");
  const d = await saveDistrict(admin, null, riyadh, uniq("حي الربيع"));
  const owner = await createUser(c, { role: "owner" });
  await setDistrict(owner, await createProperty(c, owner), d);
  await expectError(as(c, owner, () => c.query("select public.admin_districts($1)", [riyadh])), "ADMIN_ONLY");
  const list = await as(c, admin, async () => (await c.query("select r from public.admin_districts($1) r", [riyadh])).rows.map((x) => x.r));
  expect(list.find((x: { id: number }) => x.id === d)).toMatchObject({ city_id: riyadh, chalets: 1, providers: 0, active: true });
});
