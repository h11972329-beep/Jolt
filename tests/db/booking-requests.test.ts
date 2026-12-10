import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectDenied, expectError } from "./helpers";
import { completeProperty, insertBooking } from "./fixtures";

let c: pg.Client;
beforeAll(async () => {
  c = await db();
  await c.query("update public.feature_flags set enabled = true where key = 'stay_bookings'");
});
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key = 'stay_bookings'");
  await c?.end();
});

// Dates are written as if 2027-03-03 (a Wednesday) were the anchor; D() moves them by whole weeks so the anchor
// lands at least 45 days ahead of today, keeping every weekday and every gap between dates.
const ORIGIN = Date.UTC(2027, 2, 3);
const WEEK = 7 * 86400000;
const SHIFT = Math.ceil((Date.now() + 45 * 86400000 - ORIGIN) / WEEK) * WEEK;
const D = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + SHIFT).toISOString().slice(0, 10);

let phoneSeq = 10000000 + (Date.now() % 80000000);
const newPhone = () => `05${String(phoneSeq++).padStart(8, "0")}`;

/** An active, bookable property (status and bookings_enabled are admin-only, so set them as superuser). */
async function activeProperty(owner: string, opts: { unit?: "night" | "period" } = {}): Promise<string> {
  const id = await completeProperty(c, owner);
  await c.query("update public.users set phone = '0555555555' where id = $1", [owner]);
  await c.query("update public.properties set status = 'active', bookings_enabled = true, booking_unit = $2 where id = $1",
    [id, opts.unit ?? "night"]);
  return id;
}

const anon = <T>(fn: () => Promise<T>) => as(c, null, fn);
const readOtp = async (phone: string): Promise<string> =>
  (await c.query("select payload->>'code' as code from public.notifications where phone = $1 and type = 'otp' order by created_at desc limit 1", [phone])).rows[0].code;
const requestOtp = (phone: string) => asService(c, () => c.query("select public.request_otp($1)", [phone]));

type Req = { reference: string | null; tracking_token: string | null; error: string | null };
async function book(id: string, inDate: string, outDate: string | null, opts: { phone?: string; code?: string; period?: string } = {}): Promise<Req> {
  const phone = opts.phone ?? newPhone();
  let code = opts.code;
  if (!code) {
    await requestOtp(phone);
    code = await readOtp(phone);
  }
  const { rows } = await anon(() =>
    c.query("select * from public.create_booking_request($1, $2, $3, $4, 'سارة أحمد', $5, $6, 4, 'نصل متأخرين')",
      [id, inDate, outDate, opts.period ?? null, phone, code]));
  return rows[0];
}

// D("2027-03-03") is a Wednesday; 03-04 Thursday, 03-05 Friday, 03-06 Saturday.
test("public_calendar reveals availability only, and only for visible properties", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  await c.query(`insert into public.availability (property_id, date) values ($1, '${D("2027-03-08")}')`, [id]);
  await insertBooking(c, id, D("2027-03-10"), D("2027-03-11"));
  const res = await anon(() => c.query(`select * from public.public_calendar($1, '${D("2027-03-07")}', '${D("2027-03-11")}')`, [id]));
  expect(res.fields.map((f) => f.name)).toEqual(["day", "price", "available", "min_nights"]);
  expect(res.rows.map((r) => r.available)).toEqual([true, false, true, false, true]);

  const draft = await completeProperty(c, owner);
  expect((await anon(() => c.query(`select * from public.public_calendar($1, '${D("2027-03-07")}', '${D("2027-03-08")}')`, [draft]))).rowCount).toBe(0);
  expect((await as(c, owner, () => c.query(`select * from public.public_calendar($1, '${D("2027-03-07")}', '${D("2027-03-08")}')`, [draft]))).rowCount).toBe(2);
});

test("public_calendar: a period chalet's day stays open while any period on it is free", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  const add = async (name: string, a: string, b: string) => (await c.query(
    "insert into public.property_periods (property_id, name, start_time, end_time, price) values ($1, $2, $3, $4, 40000) returning id",
    [id, name, a, b])).rows[0].id as string;
  const morning = await add("صباحية", "08:00", "16:00");
  const evening = await add("مسائية", "17:00", "23:00");
  await c.query("update public.properties set booking_unit = 'period' where id = $1", [id]);
  const day = async () => (await anon(() => c.query(
    `select available from public.public_calendar($1, '${D("2027-03-10")}', '${D("2027-03-10")}')`, [id]))).rows[0].available;
  expect(await day()).toBe(true);
  expect((await book(id, D("2027-03-10"), null, { period: morning })).error).toBeNull();
  expect(await day()).toBe(true);
  await expectError(book(id, D("2027-03-10"), null, { period: morning }), "UNAVAILABLE");
  expect((await book(id, D("2027-03-10"), null, { period: evening })).error).toBeNull();
  expect(await day()).toBe(false);
});

test("quote_stay prices nights from the calendar and refuses bad stays", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  await c.query("insert into public.pricing_rules (property_id, kind, weekdays, price, priority) values ($1, 'weekday', '{4,5}', 120000, 10)", [id]);
  const q = (a: string, b: string | null, period: string | null = null) =>
    anon(() => c.query("select nights, subtotal::text, stay from public.quote_stay($1, $2::date, $3::date, $4)", [id, a, b, period]));
  const ok = (await q(D("2027-03-03"), D("2027-03-06"))).rows[0];
  expect(ok).toMatchObject({ nights: 3, subtotal: String(85000 + 120000 + 120000) });
  await expectError(q(D("2027-03-03"), D("2027-03-03")), "DATES_INVALID");
  await expectError(anon(() => c.query("select * from public.quote_stay($1, current_date - 1, current_date + 1, null)", [id])), "DATES_INVALID");
  await expectError(q(D("2027-03-01"), D("2027-04-01")), "TOO_LONG");
  await c.query(`insert into public.availability (property_id, date) values ($1, '${D("2027-03-04")}')`, [id]);
  await expectError(q(D("2027-03-03"), D("2027-03-06")), "UNAVAILABLE");
  await c.query(`insert into public.pricing_rules (property_id, kind, date_from, date_to, price, min_nights) values ($1, 'season', '${D("2027-03-20")}', '${D("2027-03-31")}', 150000, 3)`, [id]);
  await expectError(q(D("2027-03-21"), D("2027-03-23")), "MIN_NIGHTS");
  expect((await q(D("2027-03-21"), D("2027-03-24"))).rows[0].nights).toBe(3);

  const pOwner = await createUser(c, { role: "owner" });
  const pid = await activeProperty(pOwner);
  const period = (await c.query("insert into public.property_periods (property_id, name, start_time, end_time, price) values ($1, 'صباحية', '08:00', '16:00', 40000) returning id", [pid])).rows[0].id;
  await c.query("update public.properties set booking_unit = 'period' where id = $1", [pid]);
  const pq = (p: string) => anon(() => c.query(`select nights, subtotal::text from public.quote_stay($1, '${D("2027-03-10")}', null, $2)`, [pid, p]));
  expect((await pq(period)).rows[0]).toEqual({ nights: 0, subtotal: "40000" });
  const other = (await c.query("insert into public.property_periods (property_id, name, start_time, end_time, price) values ($1, 'x', '08:00', '12:00', 1) returning id", [id])).rows[0].id;
  await expectError(pq(other), "PERIOD_INVALID");
});

test("the old SMS code request is closed to visitors and signed-in users (only the server may call it)", async () => {
  await expectDenied(anon(() => c.query("select public.request_otp($1)", [newPhone()])));
  await expectDenied(as(c, await createUser(c, { role: "owner" }), () => c.query("select public.request_otp($1)", [newPhone()])));
});

test("request_otp validates the phone, rate-limits, and keeps codes away from anon", async () => {
  await expectError(requestOtp("12345"), "PHONE_INVALID");
  const phone = newPhone();
  await requestOtp(phone);
  await requestOtp(phone);
  await requestOtp(phone);
  await expectError(requestOtp(phone), "OTP_RATE_LIMIT");
  expect(await readOtp(phone)).toMatch(/^[0-9]{6}$/);
  await expectError(anon(() => c.query("select * from public.otp_verifications")), "permission denied");
  expect((await anon(() => c.query("select * from public.notifications"))).rowCount).toBe(0);
});

test("request_otp: two sends racing for one phone cannot pass the limit together", async () => {
  const phone = newPhone();
  await requestOtp(phone);
  await requestOtp(phone);
  const other = await db();
  try {
    await c.query("begin");
    await c.query("set local role service_role");
    await c.query("select public.request_otp($1)", [phone]);
    const second = asService(other, () => other.query("select public.request_otp($1)", [phone]));
    await new Promise((r) => setTimeout(r, 300));
    await c.query("commit");
    await expectError(second, "OTP_RATE_LIMIT");
  } finally {
    await c.query("rollback").catch(() => {});
    await other.end();
  }
});

test("create_booking_request stores a held request with the server price", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  const phone = newPhone();
  const r = await book(id, D("2027-04-04"), D("2027-04-06"), { phone });
  expect(r.error).toBeNull();
  expect(r.reference).toMatch(/^JLT-/);
  expect(r.tracking_token).toMatch(/^[0-9a-f]{48}$/);
  const b = (await c.query("select *, extract(epoch from hold_expires_at - now()) as hold from public.bookings where reference = $1", [r.reference])).rows[0];
  expect(b).toMatchObject({ status: "pending_approval", payment_status: "unpaid", source: "web", nights: 2 });
  expect(Number(b.total)).toBe(85000 * 2);
  expect(Number(b.hold)).toBeGreaterThan(23.9 * 3600);
  const g = (await c.query("select * from public.booking_guests where booking_id = $1", [b.id])).rows[0];
  expect(g).toMatchObject({ name: "سارة أحمد", phone, guests_count: 4, notes: "نصل متأخرين" });
  expect((await c.query("select consumed_at from public.otp_verifications where phone = $1", [phone])).rows[0].consumed_at).not.toBeNull();
  const n = await c.query("select type, channel from public.notifications where user_id = $1", [owner]);
  expect(n.rows).toEqual([{ type: "booking_request", channel: "in_app" }]);
});

test("requests are refused unless bookings are open everywhere", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  await c.query("update public.feature_flags set enabled = false where key = 'stay_bookings'");
  await expectError(book(id, D("2027-05-01"), D("2027-05-02")), "BOOKINGS_CLOSED");
  await c.query("update public.feature_flags set enabled = true where key = 'stay_bookings'");
  await c.query("update public.properties set bookings_enabled = false where id = $1", [id]);
  await expectError(book(id, D("2027-05-01"), D("2027-05-02")), "BOOKINGS_CLOSED");
  const draft = await completeProperty(c, owner);
  await expectError(book(draft, D("2027-05-01"), D("2027-05-02")), "BOOKINGS_CLOSED");
});

test("OTP: wrong codes count and lock, codes are single-use and expire", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  const phone = newPhone();
  await requestOtp(phone);
  const code = await readOtp(phone);
  const wrong = code === "000000" ? "111111" : "000000";
  expect((await book(id, D("2027-06-01"), D("2027-06-02"), { phone, code: wrong })).error).toBe("OTP_INVALID");
  expect((await c.query("select attempts from public.otp_verifications where phone = $1", [phone])).rows[0].attempts).toBe(1);
  for (let i = 0; i < 4; i++) await book(id, D("2027-06-01"), D("2027-06-02"), { phone, code: wrong });
  expect((await book(id, D("2027-06-01"), D("2027-06-02"), { phone, code })).error).toBe("OTP_LOCKED");

  const p2 = newPhone();
  await requestOtp(p2);
  const c2 = await readOtp(p2);
  expect((await book(id, D("2027-06-03"), D("2027-06-04"), { phone: p2, code: c2 })).error).toBeNull();
  expect((await book(id, D("2027-06-05"), D("2027-06-06"), { phone: p2, code: c2 })).error).toBe("OTP_EXPIRED");

  const p3 = newPhone();
  await requestOtp(p3);
  const c3 = await readOtp(p3);
  await c.query("update public.otp_verifications set expires_at = now() - interval '1 minute' where phone = $1", [p3]);
  expect((await book(id, D("2027-06-05"), D("2027-06-06"), { phone: p3, code: c3 })).error).toBe("OTP_EXPIRED");
});

test("overlapping requests: one wins, the other gets DATES_TAKEN; checkout day is free", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  expect((await book(id, D("2027-07-01"), D("2027-07-03"))).error).toBeNull();
  await expectError(book(id, D("2027-07-02"), D("2027-07-04")), "UNAVAILABLE");
  expect((await book(id, D("2027-07-03"), D("2027-07-04"))).error).toBeNull();
  // A collision the day-level availability check cannot see (as when two requests race): an early-morning stay
  // on 07-11 overlaps the 07-10 night's checkout morning, so only the exclusion constraint stops it.
  await c.query(`insert into public.bookings (property_id, stay, nights, subtotal, total, status)
    values ($1, tstzrange(('${D("2027-07-11")}'::date + time '06:00') at time zone 'Asia/Riyadh',
                          ('${D("2027-07-11")}'::date + time '10:00') at time zone 'Asia/Riyadh', '[)'), 0, 1, 1, 'confirmed')`, [id]);
  await expectError(book(id, D("2027-07-10"), D("2027-07-11")), "DATES_TAKEN");
});

test("one phone may hold at most 3 open requests", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  const phone = newPhone();
  for (const [a, b] of [["2027-08-01", "2027-08-02"], ["2027-08-03", "2027-08-04"], ["2027-08-05", "2027-08-06"]]) {
    expect((await book(id, D(a), D(b), { phone })).error).toBeNull();
  }
  await expectError(book(id, D("2027-08-10"), D("2027-08-11"), { phone, code: "000000" }), "TOO_MANY_REQUESTS");
});

test("booking_by_token shows one booking and hides the owner's phone once closed", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  const r = await book(id, D("2027-09-01"), D("2027-09-02"));
  const get = (t: string) => anon(() => c.query("select public.booking_by_token($1) as b", [t])).then((x) => x.rows[0].b);
  const b = await get(r.tracking_token!);
  expect(b).toMatchObject({ reference: r.reference, status: "pending_approval", guest_name: "سارة أحمد", owner_phone: "0555555555", nights: 1 });
  expect(b.property.name).toBe("شاليه");
  expect(await get("a".repeat(48))).toBeNull();
  expect(await get("short")).toBeNull();
  expect((await anon(() => c.query("select * from public.bookings"))).rowCount).toBe(0);
  const bid = (await c.query("select id from public.bookings where reference = $1", [r.reference])).rows[0].id;
  await as(c, owner, () => c.query("select public.owner_decide_booking($1, 'reject', 'التاريخ محجوز خارج المنصة')", [bid]));
  expect((await get(r.tracking_token!)).owner_phone).toBeNull();
});

test("owner_decide_booking: allowed moves, notifications, and nobody else's bookings", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  const phone = newPhone();
  const r = await book(id, D("2027-10-01"), D("2027-10-02"), { phone });
  const bid = (await c.query("select id from public.bookings where reference = $1", [r.reference])).rows[0].id;
  const decide = (who: string, d: string) => as(c, who, () => c.query("select public.owner_decide_booking($1, $2, null)", [bid, d]));
  const stranger = await createUser(c, { role: "owner" });
  await expectError(decide(stranger, "confirm"), "NOT_FOUND");
  await decide(owner, "confirm");
  await expectError(decide(owner, "confirm"), "BAD_TRANSITION");
  await decide(owner, "cancel");
  const sms = await c.query("select type from public.notifications where phone = $1 and type <> 'otp' order by created_at", [phone]);
  expect(sms.rows.map((x) => x.type)).toEqual(["booking_received", "booking_confirmed", "booking_cancelled"]);
  await expectError(as(c, owner, () => c.query("update public.bookings set status = 'confirmed' where id = $1", [bid])), "BAD_TRANSITION");
});

test("expire_stale_bookings expires old requests, completes past stays, and frees dates", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await activeProperty(owner);
  const r = await book(id, D("2027-11-01"), D("2027-11-03"));
  await c.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where reference = $1", [r.reference]);
  const past = await insertBooking(c, id, "2020-01-01", "2020-01-02");
  const n = (await asService(c, () => c.query("select public.expire_stale_bookings() as n"))).rows[0].n;
  expect(n).toBeGreaterThanOrEqual(2);
  const st = async (ref: string) => (await c.query("select status from public.bookings where reference = $1", [ref])).rows[0].status;
  expect(await st(r.reference!)).toBe("expired");
  expect(await st(past.reference)).toBe("completed");
  expect((await book(id, D("2027-11-01"), D("2027-11-03"))).error).toBeNull();
  await expectError(anon(() => c.query("select public.expire_stale_bookings()")), "permission denied");
});

test("owner_create_booking enters a confirmed manual booking, even on closed days or with bookings off", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner); // draft, not bookable by the public
  await c.query(`insert into public.availability (property_id, date) values ($1, '${D("2027-12-02")}')`, [id]);
  const make = (who: string, a: string, b: string) => as(c, who, () =>
    c.query("select public.owner_create_booking($1, $2, $3, null, 'خالد', '0501112233', 2, null) as id", [id, a, b]));
  const bid = (await make(owner, D("2027-12-01"), D("2027-12-03"))).rows[0].id;
  const b = (await c.query("select status, source, total::int from public.bookings where id = $1", [bid])).rows[0];
  expect(b).toEqual({ status: "confirmed", source: "owner_manual", total: 170000 });
  await expectError(make(owner, D("2027-12-02"), D("2027-12-04")), "DATES_TAKEN");
  const stranger = await createUser(c, { role: "owner" });
  await expectError(make(stranger, D("2027-12-10"), D("2027-12-11")), "NOT_FOUND");
});
