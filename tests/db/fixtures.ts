import type pg from "pg";
import { randomUUID } from "node:crypto";
import { as } from "./helpers";

let seq = 0;

/** Creates a property owned by `owner` (via RLS as that owner); `extra` fields are set as superuser. */
export async function createProperty(c: pg.Client, owner: string, extra: Record<string, unknown> = {}): Promise<string> {
  const city = (await c.query("select id from public.cities where name_ar = 'الرياض'")).rows[0].id;
  const slug = `chalet-${Date.now()}-${seq++}`;
  const { rows } = await as(c, owner, () =>
    c.query("insert into public.properties (owner_id, slug, name, city_id) values ($1, $2, 'شاليه', $3) returning id", [owner, slug, city]),
  );
  if (Object.keys(extra).length) {
    const sets = Object.keys(extra).map((k, i) => `${k} = $${i + 2}`).join(", ");
    await c.query(`update public.properties set ${sets} where id = $1`, [rows[0].id, ...Object.values(extra)]);
  }
  return rows[0].id;
}

/** Inserts a booking as superuser (the server path); stay is [checkIn, checkOut) in Riyadh time. */
export async function insertBooking(
  c: pg.Client,
  propertyId: string,
  checkIn: string,
  checkOut: string,
  status = "confirmed",
): Promise<{ id: string; reference: string }> {
  const { rows } = await c.query(
    `insert into public.bookings (property_id, stay, nights, subtotal, total, status)
     values ($1, tstzrange(($2::date + time '16:00') at time zone 'Asia/Riyadh', ($3::date + time '12:00') at time zone 'Asia/Riyadh', '[)'),
             ($3::date - $2::date), 100000, 100000, $4::public.booking_status)
     returning id, reference`,
    [propertyId, checkIn, checkOut, status],
  );
  return rows[0];
}

/** A draft property with everything the submit gate needs (set as superuser); returns its id. */
export async function completeProperty(c: pg.Client, owner: string, opts: { images?: number } = {}): Promise<string> {
  const policy = (await c.query("select id from public.cancellation_policies where owner_id is null order by created_at limit 1")).rows[0].id;
  const id = await createProperty(c, owner, {
    address: "حي النرجس", description: "شاليه للعائلات", max_guests: 20,
    cancellation_policy_id: policy, license_number: "TL-123456",
  });
  const n = opts.images ?? 3;
  for (let i = 0; i < n; i++) {
    await c.query("insert into public.property_images (property_id, path, sort_order, is_cover) values ($1, $2, $3, $4)",
      [id, `${id}/${randomUUID()}.webp`, i, i === 0]);
  }
  await c.query("insert into public.pricing_rules (property_id, kind, price) values ($1, 'base', 85000)", [id]);
  await c.query("update public.users set selected_plan_id = (select id from public.plans where key = 'basic') where id = $1", [owner]);
  return id;
}

/** A provider user with a draft service_providers row (status pending, not submitted). */
export async function draftProvider(c: pg.Client, cityName = "الرياض"): Promise<{ user: string; providerId: string; cityId: number }> {
  const { createUser } = await import("./helpers");
  const user = await createUser(c, { role: "provider" });
  const cityId = (await c.query("select id from public.cities where name_ar = $1", [cityName])).rows[0].id as number;
  const { rows } = await as(c, user, () =>
    c.query("insert into public.service_providers (user_id, business_name, contact_phone, base_city_id) values ($1, 'مؤسسة المرح', '0555555555', $2) returning id",
      [user, cityId]));
  return { user, providerId: rows[0].id, cityId };
}

/** Adds coverage for the provider's city and one pending service with one image row; returns the service id. */
export async function completeProvider(c: pg.Client, p: { user: string; providerId: string; cityId: number }): Promise<string> {
  const cat = (await c.query("select id from public.service_categories where key = 'sweets_machines'")).rows[0].id;
  return as(c, p.user, async () => {
    await c.query("insert into public.provider_coverage (provider_id, city_id, delivery_fee, travel_minutes) values ($1, $2, 5000, 40) on conflict do nothing", [p.providerId, p.cityId]);
    const s = (await c.query("insert into public.services (provider_id, category_id, name, price) values ($1, $2, 'آلة آيسكريم', 30000) returning id",
      [p.providerId, cat])).rows[0].id as string;
    await c.query("insert into public.service_images (service_id, path) values ($1, $2)", [s, `${s}/a.webp`]);
    return s;
  });
}

export type Market = {
  admin: string; owner: string; prop: string; provider: { user: string; providerId: string; cityId: number };
  serviceId: string; ruleId: string;
};

/** A premium owner's active Riyadh chalet with an approved provider's active service enabled, under a reviewed
 *  provider-scoped rule (7333/2667/0). Turns the services_marketplace flag on; callers turn it off in afterAll. */
export async function premiumOwnerWithEnabledService(c: pg.Client): Promise<Market> {
  const { createUser, makeAdmin } = await import("./helpers");
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  const provider = await draftProvider(c);
  const serviceId = await completeProvider(c, provider);
  await as(c, provider.user, () => c.query("select public.submit_provider()"));
  await as(c, admin, () => c.query("select public.admin_review_provider($1, 'approve', null)", [provider.providerId]));
  await as(c, admin, () => c.query("select public.admin_review_service($1, 'approve', null)", [serviceId]));
  const owner = await createUser(c, { role: "owner" });
  await c.query("update public.users set selected_plan_id = (select id from public.plans where key = 'premium') where id = $1", [owner]);
  const prop = await createProperty(c, owner, { status: "active", address: "حي النرجس", lat: 24.8, lng: 46.6 });
  await as(c, owner, () => c.query("insert into public.property_services (property_id, service_id) values ($1, $2)", [prop, serviceId]));
  const ruleId = (await c.query(
    "insert into public.commission_rules (scope, scope_id, provider_pct, owner_pct, platform_pct) values ('provider', $1, 7333, 2667, 0) returning id",
    [provider.providerId])).rows[0].id as string;
  await c.query("update public.feature_flags set enabled = true where key = 'services_marketplace'");
  return { admin, owner, prop, provider, serviceId, ruleId };
}
