import type pg from "pg";
import { randomUUID } from "node:crypto";
import { as, asService } from "./helpers";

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

let fixturePhone = 30000000 + (Date.now() % 60000000);
/** A fresh guest phone number (05xxxxxxxx). */
export const guestPhone = () => `05${String(fixturePhone++).padStart(8, "0")}`;

/** Requests an OTP for `phone` as the server and returns the plain code from the outbox. */
export async function guestOtp(c: pg.Client, phone: string): Promise<string> {
  await asService(c, () => c.query("select public.request_otp($1)", [phone]));
  return (await c.query("select payload->>'code' code from public.notifications where phone = $1 and type = 'otp' order by created_at desc limit 1",
    [phone])).rows[0].code;
}

export type ReadyBooking = { owner: string; prop: string; id: string; token: string; reference: string; phone: string; amount: number };

/** An online booking request (2 nights, 40 days ahead) on a fresh active chalet in the given booking mode, still
 *  pending_payment. Turns stay_bookings and online_payments on; callers turn them off in afterAll. */
export async function paidReadyBooking(c: pg.Client, opts: { mode?: "instant" | "request" } = {}): Promise<ReadyBooking> {
  const { createUser } = await import("./helpers");
  const owner = await createUser(c, { role: "owner" });
  const prop = await completeProperty(c, owner);
  await c.query("update public.users set phone = '0555555555' where id = $1", [owner]);
  await c.query("update public.properties set status = 'active', bookings_enabled = true, booking_mode = $2 where id = $1",
    [prop, opts.mode ?? "instant"]);
  await c.query("update public.feature_flags set enabled = true where key in ('stay_bookings', 'online_payments')");
  const phone = guestPhone();
  const code = await guestOtp(c, phone);
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const { rows } = await as(c, null, () => c.query(
    "select * from public.create_booking_request($1, $2, $3, null, 'سارة أحمد', $4, $5, 4, null, true)",
    [prop, day(40), day(42), phone, code]));
  if (rows[0].error) throw new Error(rows[0].error);
  const b = (await c.query("select id, reference, total from public.bookings where tracking_token = $1", [rows[0].tracking_token])).rows[0];
  return { owner, prop, id: b.id, token: rows[0].tracking_token, reference: b.reference, phone, amount: Number(b.total) };
}

export type ReadyOrder = { m: Market; id: string; token: string; reference: string; phone: string; amount: number };

/** An online QR order (price 30000 + delivery 5000) in pending_payment. Turns services_marketplace and online_payments
 *  on; callers turn them off in afterAll. */
export async function onlineOrder(c: pg.Client, m?: Market): Promise<ReadyOrder> {
  const market = m ?? (await premiumOwnerWithEnabledService(c));
  await c.query("update public.feature_flags set enabled = true where key = 'online_payments'");
  const phone = guestPhone();
  const code = await guestOtp(c, phone);
  const at = new Date(Date.now() + 2 * 3600e3).toISOString();
  const { rows } = await as(c, null, () => c.query(
    "select * from public.create_service_order_qr($1, $2, $3, 'online', 'سارة', $4, $5, null, true)",
    [market.prop, market.serviceId, at, phone, code]));
  if (rows[0].error) throw new Error(rows[0].error);
  const o = (await c.query("select id, reference, total from public.service_orders where tracking_token = $1", [rows[0].tracking_token])).rows[0];
  return { m: market, id: o.id, token: rows[0].tracking_token, reference: o.reference, phone, amount: Number(o.total) };
}

let fixtureGateway = 0;
/** The server's pay path as service_role: open_payment → attach_gateway_payment → confirm_payment('paid').
 *  Returns the payment id and confirm's answer. */
export async function payTarget(c: pg.Client, purpose: "booking" | "service_order", token: string, amount: number, fee = 0,
                                isTest = false): Promise<{ payment: string; result: string }> {
  const { asService } = await import("./helpers");
  const gid = `inv_fx_${Date.now()}_${fixtureGateway++}`;
  return asService(c, async () => {
    const payment = (await c.query("select payment_id from public.open_payment($1, $2)", [purpose, token])).rows[0].payment_id as string;
    await c.query("select public.attach_gateway_payment($1, $2, $3)", [payment, gid, isTest]);
    const result = (await c.query("select public.confirm_payment($1, $2, 'paid', $3, 'SAR', $4, $5) r",
      [payment, gid, amount, fee, JSON.stringify({ id: gid, card_payment_id: `pay_${gid}` })])).rows[0].r as string;
    return { payment, result };
  });
}

/** A booking waiting for a bank transfer: paidReadyBooking, then open_bank_transfer as service_role (10-minute hold). */
export async function bankTransferBooking(c: pg.Client, opts: { mode?: "instant" | "request" } = {}): Promise<ReadyBooking & { payment: string }> {
  const { asService } = await import("./helpers");
  const b = await paidReadyBooking(c, opts);
  const payment = await asService(c, async () =>
    (await c.query("select payment_id from public.open_bank_transfer($1)", [b.token])).rows[0].payment_id as string);
  return { ...b, payment };
}

/** Give the owner a live 14-day premium trial (as approving a first chalet would). */
export async function activeTrial(c: pg.Client, owner: string): Promise<void> {
  await c.query(
    `insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
     select $1, id, 'trialing', now(), now() + interval '14 days' from public.plans where key = 'premium'
     on conflict (user_id) do update set plan_id = excluded.plan_id, status = 'trialing', current_period_end = excluded.current_period_end`,
    [owner]);
}

/** End the owner's subscription (trial over, not renewed): the services marketplace closes. */
export async function expireSubscription(c: pg.Client, owner: string): Promise<void> {
  await activeTrial(c, owner);
  await c.query("update public.subscriptions set status = 'expired', current_period_end = now() - interval '1 minute' where user_id = $1", [owner]);
}

export const SUPPLIER_PROFILE = {
  trade_name: "مصنع الراحة", legal_name: "شركة الراحة للأثاث", cr_number: "1010123456", vat_number: null,
  contact_phone: "0555000111", email: "sales@raha.test", about: "مصنع أثاث خارجي وجلسات للشاليهات منذ 2010.",
};
export const SUPPLIER_TERMS = {
  default_warranty: "سنتان على الهيكل", default_sale_terms: "يُسلَّم المنتج بعد تأكيد الطلب والتحويل.",
  default_return_policy: "يُسترجع خلال 7 أيام إن لم يُستخدم.",
};

/** A supplier user with a saved profile (draft, no areas or terms yet). */
export async function draftSupplier(c: pg.Client, cityName = "الرياض"): Promise<{ user: string; supplierId: string; cityId: number }> {
  const { createUser } = await import("./helpers");
  const user = await createUser(c, { role: "supplier" });
  const cityId = (await c.query("select id from public.cities where name_ar = $1", [cityName])).rows[0].id as number;
  const supplierId = await as(c, user, async () =>
    (await c.query("select public.save_supplier_profile($1) id", [{ ...SUPPLIER_PROFILE, main_city_id: cityId }])).rows[0].id as string);
  return { user, supplierId, cityId };
}

export const area = (cityId: number, extra: Record<string, unknown> = {}) => ({
  city_id: cityId, delivery_available: true, delivery_fee: 15000, installation_available: true, installation_fee: 5000,
  lead_days_min: 2, lead_days_max: 5, ...extra,
});

/** A supplier with areas and terms, submitted and approved by a fresh admin. */
export async function approvedSupplier(c: pg.Client): Promise<{ user: string; supplierId: string; cityId: number; admin: string }> {
  const { createUser, makeAdmin } = await import("./helpers");
  const s = await draftSupplier(c);
  await as(c, s.user, async () => {
    await c.query("select public.set_supplier_areas($1)", [JSON.stringify([area(s.cityId)])]);
    await c.query("select public.save_supplier_terms($1)", [SUPPLIER_TERMS]);
    await c.query("select public.submit_supplier('v1')");
  });
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  await as(c, admin, () => c.query("select public.admin_review_supplier($1, 'approve', null)", [s.supplierId]));
  return { ...s, admin };
}

export const PRODUCT = {
  name: "جلسة خارجية 5 مقاعد", brand: "الراحة", description: "جلسة خارجية مقاومة للشمس والماء مع وسائد قابلة للغسل.",
  specs: [{ label: "الخامة", value: "ألمنيوم" }], base_price: 500000, partner_price: 420000, price_type: "fixed",
  min_order_qty: 1, stock_status: "in_stock", warranty: "سنتان", sale_terms: "يُسلّم بعد تأكيد الطلب والتحويل.",
  return_policy: "يُسترجع خلال 7 أيام إن لم يُستخدم.",
};

/** A complete product (with one photo) owned by supplier `s`; not published. */
export async function completeProduct(c: pg.Client, s: { user: string; supplierId: string }, extra: Record<string, unknown> = {}): Promise<string> {
  const cat = (await c.query("select id from public.supplier_categories where slug = 'furniture'")).rows[0].id;
  return as(c, s.user, async () => {
    const id = (await c.query("select public.save_product(null, $1) id", [{ ...PRODUCT, category_id: cat, ...extra }])).rows[0].id as string;
    await c.query("select public.set_product_images($1, $2)", [id, [`${s.supplierId}/${id}/a.webp`]]);
    return id;
  });
}

/** A complete product of supplier `s`, published at once (pre-review switched off for the call). */
export async function publishedProduct(c: pg.Client, s: { user: string; supplierId: string }, extra: Record<string, unknown> = {}): Promise<string> {
  const id = await completeProduct(c, s, extra);
  await c.query("update public.feature_flags set enabled = false where key = 'supplier_product_prereview'");
  try {
    await as(c, s.user, () => c.query("select public.publish_product($1)", [id]));
  } finally {
    await c.query("update public.feature_flags set enabled = true where key = 'supplier_product_prereview'");
  }
  return id;
}

export const PAYOUT = { iban: "SA0380000000608010167519", beneficiary: "مصنع الراحة", bank_name: "بنك الراجحي", payment_link: "https://pay.example.com/raha" };

/** An approved supplier with approved bank details and payment link, and the given payment methods on. */
export async function payableSupplier(c: pg.Client, methods: Record<string, unknown> = { bank_transfer: true, payment_link: true, cash_on_delivery: true, deposit: true, deposit_pct: 30 }) {
  const s = await approvedSupplier(c);
  await as(c, s.user, async () => {
    await c.query("select public.submit_payout_details($1)", [PAYOUT]);
    await c.query("select public.save_payment_methods($1)", [methods]);
  });
  await as(c, s.admin, () => c.query("select public.admin_review_payout($1, 'approve', null)", [s.supplierId]));
  return s;
}

export type OrderInput = { variant?: string | null; quantity?: number; delivery?: boolean; installation?: boolean; method?: string;
  address?: string; note?: string | null };

/** Quotes then places an order as `owner` with the quoted total; returns the order id and the quote. */
export async function placeOrder(c: pg.Client, owner: string, product: string, city: number, o: OrderInput = {}) {
  const i = { variant: null, quantity: 1, delivery: true, installation: false, method: "bank_transfer", address: "حي النرجس، شارع الأمير سلطان", note: null, ...o };
  return as(c, owner, async () => {
    const quote = (await c.query("select public.quote_order($1, $2, $3, $4, $5, $6, $7) q",
      [product, i.variant, city, i.quantity, i.delivery, i.installation, i.method])).rows[0].q;
    const id = (await c.query("select public.place_order($1) id", [{ product, variant: i.variant, city, quantity: i.quantity,
      delivery: i.delivery, installation: i.installation, method: i.method, address: i.address, note: i.note, expected_total: quote.total, expected_deposit: quote.deposit_amount }])).rows[0].id as string;
    return { id, quote };
  });
}

export type NegotiationInput = { variant?: string | null; quantity?: number; delivery?: boolean; installation?: boolean;
  unit_price?: number; note?: string | null };

/** Opens a negotiation as `owner` with a first offer (default 4000 SAR a unit, one unit, delivery); returns its id. */
export async function startNegotiation(c: pg.Client, owner: string, product: string, city: number, o: NegotiationInput = {}) {
  const i = { variant: null, quantity: 1, delivery: true, installation: false, unit_price: 400000, note: null, ...o };
  return as(c, owner, async () =>
    (await c.query("select public.start_negotiation($1) id", [{ product, city, ...i }])).rows[0].id as string);
}
