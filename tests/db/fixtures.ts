import type pg from "pg";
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
