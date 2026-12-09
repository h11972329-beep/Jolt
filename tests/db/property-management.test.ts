import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError } from "./helpers";
import { completeProperty, createProperty, insertBooking } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

type Day = { day: string; price: string | null; source: string | null; closed: boolean; booked: boolean; min_nights: number };
const cal = async (owner: string, id: string, from: string, to: string): Promise<Record<string, Day>> => {
  const { rows } = await as(c, owner, () =>
    c.query("select day::text, price::text, source, closed, booked, min_nights from public.price_calendar($1, $2, $3)", [id, from, to]));
  return Object.fromEntries(rows.map((r: Day) => [r.day, r]));
};
const rule = (id: string, kind: string, price: number, extra: Record<string, unknown> = {}) =>
  c.query(
    `insert into public.pricing_rules (property_id, kind, price, weekdays, date_from, date_to, min_nights)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, kind, price, extra.weekdays ?? null, extra.from ?? null, extra.to ?? null, extra.min_nights ?? null],
  );

// 2027-03-04 is a Thursday, 2027-03-07 a Sunday.
test("price_calendar precedence: base < weekday < season < date; min_nights from season", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await rule(id, "weekday", 120000, { weekdays: [4, 5] });
  await rule(id, "season", 150000, { from: "2027-03-06", to: "2027-03-10", min_nights: 2 });
  await rule(id, "date", 300000, { from: "2027-03-08", to: "2027-03-08" });
  const d = await cal(owner, id, "2027-03-03", "2027-03-11");
  expect(Object.keys(d)).toHaveLength(9);
  expect(d["2027-03-03"]).toMatchObject({ price: "85000", source: "base", min_nights: 1 });
  expect(d["2027-03-04"]).toMatchObject({ price: "120000", source: "weekday" });
  expect(d["2027-03-06"]).toMatchObject({ price: "150000", source: "season", min_nights: 2 });
  expect(d["2027-03-08"]).toMatchObject({ price: "300000", source: "date" });
  expect(d["2027-03-11"]).toMatchObject({ price: "120000", source: "weekday" });
  await expectError(as(c, owner, () => c.query("select * from public.price_calendar($1, '2027-01-01', '2028-06-01')", [id])), "RANGE_TOO_LONG");
});

test("price_calendar marks closed days, non-working weekdays and booked nights", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await c.query("update public.properties set working_days = '{0,1,2,3,4,5}' where id = $1", [id]); // no Saturday
  await c.query("insert into public.availability (property_id, date) values ($1, '2027-03-08')", [id]);
  await insertBooking(c, id, "2027-03-10", "2027-03-12");
  const d = await cal(owner, id, "2027-03-06", "2027-03-12");
  expect(d["2027-03-06"].closed).toBe(true); // Saturday
  expect(d["2027-03-08"].closed).toBe(true);
  expect(d["2027-03-07"].closed).toBe(false);
  expect([d["2027-03-10"].booked, d["2027-03-11"].booked, d["2027-03-12"].booked]).toEqual([true, true, false]);
});

test("overlapping seasons are refused; a season and a date rule may overlap", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await as(c, owner, () => rule(id, "season", 150000, { from: "2027-06-01", to: "2027-06-30" }));
  await expectError(as(c, owner, () => rule(id, "season", 160000, { from: "2027-06-30", to: "2027-07-05" })), "23P01");
  await as(c, owner, () => rule(id, "date", 200000, { from: "2027-06-15", to: "2027-06-15" }));
  await expectError(as(c, owner, () => rule(id, "date", 200000, { from: "2027-06-15", to: "2027-06-16" })), "23514");
  await expectError(as(c, owner, () => rule(id, "season", 1, {})), "23514");
});

test("set_closed_days closes and reopens; a booked day is refused and nothing changes", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  const count = async () => Number((await c.query("select count(*) from public.availability where property_id = $1", [id])).rows[0].count);
  await as(c, owner, () => c.query("select public.set_closed_days($1, '{2027-04-01,2027-04-02}', true)", [id]));
  await as(c, owner, () => c.query("select public.set_closed_days($1, '{2027-04-02}', true)", [id]));
  expect(await count()).toBe(2);
  await as(c, owner, () => c.query("select public.set_closed_days($1, '{2027-04-01}', false)", [id]));
  expect(await count()).toBe(1);
  await insertBooking(c, id, "2027-04-10", "2027-04-11", "pending_approval");
  await expectError(as(c, owner, () => c.query("select public.set_closed_days($1, '{2027-04-09,2027-04-10}', true)", [id])), "DAY_BOOKED");
  expect(await count()).toBe(1);
});

test("save_property_pricing replaces atomically; incomplete pricing on a submitted property is refused", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  const save = (unit: string, base: number | null, weekend: number | null, periods: unknown[]) =>
    as(c, owner, () => c.query("select public.save_property_pricing($1, $2, $3, $4, $5::jsonb)", [id, unit, base, weekend, JSON.stringify(periods)]));
  await save("night", 90000, 110000, []);
  const rules = async () => (await c.query("select kind, price::int from public.pricing_rules where property_id = $1 order by kind", [id])).rows;
  expect(await rules()).toEqual([{ kind: "base", price: 90000 }, { kind: "weekday", price: 110000 }]);
  await save("period", null, null, [{ name: "صباحية", start: "08:00", end: "16:00", price: 40000 }]);
  expect((await c.query("select booking_unit from public.properties where id = $1", [id])).rows[0].booking_unit).toBe("period");
  expect(Number((await c.query("select count(*) from public.property_periods where property_id = $1", [id])).rows[0].count)).toBe(1);
  await save("night", 90000, null, []);
  await c.query("update public.properties set status = 'pending_review' where id = $1", [id]);
  await expectError(save("night", null, null, []), "INCOMPLETE_PRICING");
  expect(await rules()).toEqual([{ kind: "base", price: 90000 }]);
});

test("set_property_amenities replaces the set", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await createProperty(c, owner);
  const ids = (await c.query("select id from public.amenities order by id limit 3")).rows.map((r: { id: number }) => r.id);
  await as(c, owner, () => c.query("select public.set_property_amenities($1, $2)", [id, ids]));
  await as(c, owner, () => c.query("select public.set_property_amenities($1, $2)", [id, [ids[2]]]));
  const { rows } = await c.query("select amenity_id from public.property_amenities where property_id = $1", [id]);
  expect(rows.map((r: { amenity_id: number }) => r.amenity_id)).toEqual([ids[2]]);
});

test("reorder_property_images follows the given order; a stale id set is refused", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner, { images: 3 });
  const imgs = (await c.query("select id from public.property_images where property_id = $1 order by sort_order", [id])).rows.map((r: { id: string }) => r.id);
  const order = [imgs[2], imgs[0], imgs[1]];
  await as(c, owner, () => c.query("select public.reorder_property_images($1, $2)", [id, order]));
  const after = (await c.query("select id from public.property_images where property_id = $1 order by sort_order", [id])).rows.map((r: { id: string }) => r.id);
  expect(after).toEqual(order);
  await expectError(as(c, owner, () => c.query("select public.reorder_property_images($1, $2)", [id, order.slice(0, 2)])), "IMAGE_SET_MISMATCH");
});

test("a submitted property keeps at least 3 photos; a draft may drop below; deleting the property cascades", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner, { images: 4 });
  await c.query("update public.properties set status = 'pending_review' where id = $1", [id]);
  const del = () => as(c, owner, () => c.query(
    "delete from public.property_images where id = (select id from public.property_images where property_id = $1 and not is_cover limit 1)", [id]));
  await del();
  await expectError(del(), "MIN_PHOTOS");
  const draft = await completeProperty(c, owner, { images: 3 });
  await as(c, owner, () => c.query("delete from public.property_images where property_id = $1 and not is_cover", [draft]));
  await as(c, owner, () => c.query("delete from public.properties where id = $1", [id]));
  expect(Number((await c.query("select count(*) from public.property_images where property_id = $1", [id])).rows[0].count)).toBe(0);
});

test("the slug is locked once the property leaves draft", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await as(c, owner, () => c.query("update public.properties set slug = $2 where id = $1", [id, `renamed-${Date.now()}`]));
  await c.query("update public.properties set status = 'pending_review' where id = $1", [id]);
  await expectError(as(c, owner, () => c.query("update public.properties set slug = $2 where id = $1", [id, `again-${Date.now()}`])), "SLUG_LOCKED");
});

test("another owner's property is untouched by every RPC", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, a);
  const imgs = (await c.query("select id from public.property_images where property_id = $1 order by sort_order", [id])).rows.map((r: { id: string }) => r.id);
  const tries = [
    "select public.set_closed_days($1, '{2027-05-01}', true)",
    "select public.save_property_pricing($1, 'night', 1, null, '[]'::jsonb)",
    "select public.set_property_amenities($1, '{1}')",
  ];
  for (const q of tries) await as(c, b, () => c.query(q, [id])).catch(() => undefined);
  await as(c, b, () => c.query("select public.reorder_property_images($1, $2)", [id, [...imgs].reverse()])).catch(() => undefined);
  const cnt = async (t: string) => Number((await c.query(`select count(*) from public.${t} where property_id = $1`, [id])).rows[0].count);
  expect(await cnt("availability")).toBe(0);
  expect(await cnt("property_amenities")).toBe(0);
  expect((await c.query("select price::int from public.pricing_rules where property_id = $1 and kind = 'base'", [id])).rows[0].price).toBe(85000);
  const order = (await c.query("select id from public.property_images where property_id = $1 order by sort_order", [id])).rows.map((r: { id: string }) => r.id);
  expect(order).toEqual(imgs);
  const rows = await as(c, b, () => c.query("select * from public.price_calendar($1, '2027-05-01', '2027-05-02')", [id]));
  expect(rows.rowCount).toBe(0);
});

test("booked means the stay overlaps the night: period bookings and a later check-in change still count", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await c.query(
    `insert into public.bookings (property_id, stay, nights, subtotal, total, status)
     values ($1, tstzrange(('2027-05-10'::date + time '08:00') at time zone 'Asia/Riyadh',
                           ('2027-05-10'::date + time '14:00') at time zone 'Asia/Riyadh', '[)'), 1, 1000, 1000, 'confirmed')`, [id]);
  await c.query("update public.properties set booking_unit = 'period' where id = $1", [id]);
  expect((await cal(owner, id, "2027-05-10", "2027-05-11"))["2027-05-10"].booked).toBe(true);
  await expectError(as(c, owner, () => c.query("select public.set_closed_days($1, '{2027-05-10}', true)", [id])), "DAY_BOOKED");
  await c.query("update public.properties set booking_unit = 'night' where id = $1", [id]);
  await insertBooking(c, id, "2027-05-20", "2027-05-22");
  await c.query("update public.properties set check_in_time = '14:00' where id = $1", [id]);
  const d = await cal(owner, id, "2027-05-19", "2027-05-22");
  expect(d["2027-05-19"].booked).toBe(false);
  expect([d["2027-05-20"].booked, d["2027-05-21"].booked, d["2027-05-22"].booked]).toEqual([true, true, false]);
});

test("a submitted property cannot lose its base price or periods by direct table writes", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  const delBase = () => as(c, owner, () => c.query("delete from public.pricing_rules where property_id = $1 and kind = 'base'", [id]));
  await c.query("update public.properties set status = 'pending_review' where id = $1", [id]);
  await expectError(delBase(), "INCOMPLETE_PRICING");
  await expectError(as(c, owner, () => c.query("update public.properties set booking_unit = 'period' where id = $1", [id])), "INCOMPLETE_PRICING");
  await as(c, owner, () => c.query("select public.save_property_pricing($1, 'period', null, null, $2::jsonb)",
    [id, JSON.stringify([{ name: "صباحية", start: "08:00", end: "16:00", price: 40000 }])]));
  await expectError(as(c, owner, () => c.query("delete from public.property_periods where property_id = $1", [id])), "INCOMPLETE_PRICING");
  await as(c, owner, () => c.query("select public.save_property_pricing($1, 'night', 90000, null, '[]'::jsonb)", [id]));
  await c.query("update public.properties set status = 'draft' where id = $1", [id]);
  await delBase();
  await c.query("delete from public.properties where id = $1", [id]);
});
