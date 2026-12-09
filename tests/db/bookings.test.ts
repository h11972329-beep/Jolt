import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError } from "./helpers";
import { createProperty, insertBooking } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

async function freshProperty() {
  const owner = await createUser(c, { role: "owner" });
  const pid = await createProperty(c, owner, { status: "active" });
  return { owner, pid };
}

test("rejects overlapping confirmed bookings", async () => {
  const { pid } = await freshProperty();
  await insertBooking(c, pid, "2027-03-10", "2027-03-12");
  await expectError(insertBooking(c, pid, "2027-03-11", "2027-03-13"), "23P01");
});

test("rejects overlapping pending_payment holds", async () => {
  const { pid } = await freshProperty();
  await insertBooking(c, pid, "2027-03-10", "2027-03-12", "pending_payment");
  await expectError(insertBooking(c, pid, "2027-03-10", "2027-03-12", "pending_payment"), "23P01");
});

test("pending_approval also blocks the dates", async () => {
  const { pid } = await freshProperty();
  await insertBooking(c, pid, "2027-03-10", "2027-03-12", "pending_approval");
  await expectError(insertBooking(c, pid, "2027-03-11", "2027-03-12"), "23P01");
});

test("cancelled booking frees dates", async () => {
  const { pid } = await freshProperty();
  const b = await insertBooking(c, pid, "2027-03-10", "2027-03-12");
  await c.query("update public.bookings set status = 'cancelled' where id = $1", [b.id]);
  await insertBooking(c, pid, "2027-03-10", "2027-03-12");
});

test("allows back-to-back stays", async () => {
  const { pid } = await freshProperty();
  await insertBooking(c, pid, "2027-03-10", "2027-03-12");
  await insertBooking(c, pid, "2027-03-12", "2027-03-14");
  // exact shared boundary instant is also allowed ([) ranges)
  await c.query(
    `insert into public.bookings (property_id, stay, nights, subtotal, total, status)
     values ($1, tstzrange('2027-04-01 08:00+03', '2027-04-01 14:00+03', '[)'), 0, 1, 1, 'confirmed'),
            ($1, tstzrange('2027-04-01 14:00+03', '2027-04-01 22:00+03', '[)'), 0, 1, 1, 'confirmed')`,
    [pid],
  );
});

test("same dates on different properties are fine", async () => {
  const p1 = await freshProperty();
  const p2 = await freshProperty();
  await insertBooking(c, p1.pid, "2027-03-10", "2027-03-12");
  await insertBooking(c, p2.pid, "2027-03-10", "2027-03-12");
});

test("owner B cannot see owner A bookings", async () => {
  const a = await freshProperty();
  const b = await freshProperty();
  const bk = await insertBooking(c, a.pid, "2027-05-01", "2027-05-02");
  const rows = await as(c, b.owner, async () => (await c.query("select id from public.bookings where id = $1", [bk.id])).rows);
  expect(rows).toEqual([]);
  const own = await as(c, a.owner, async () => (await c.query("select id from public.bookings where id = $1", [bk.id])).rows);
  expect(own).toEqual([{ id: bk.id }]);
});

test("owner cannot edit booking total", async () => {
  const { owner, pid } = await freshProperty();
  const bk = await insertBooking(c, pid, "2027-05-03", "2027-05-04");
  await expectError(as(c, owner, () => c.query("update public.bookings set total = 1 where id = $1", [bk.id])), "OWNER_FORBIDDEN_FIELD");
});

test("owner can confirm a pending booking", async () => {
  const { owner, pid } = await freshProperty();
  const bk = await insertBooking(c, pid, "2027-05-05", "2027-05-06", "pending_approval");
  await as(c, owner, () => c.query("update public.bookings set status = 'confirmed' where id = $1", [bk.id]));
});

test("owner may add manual bookings only", async () => {
  const { owner, pid } = await freshProperty();
  const insert = (source: string) =>
    as(c, owner, () =>
      c.query(
        `insert into public.bookings (property_id, stay, nights, subtotal, total, status, source)
         values ($1, tstzrange('2027-06-01 16:00+03', '2027-06-02 12:00+03'), 1, 1, 1, 'confirmed', $2)`,
        [pid, source],
      ),
    );
  await expectDenied(insert("web"));
  await insert("owner_manual");
});

test("anon cannot read bookings or guests", async () => {
  const { pid } = await freshProperty();
  const bk = await insertBooking(c, pid, "2027-07-01", "2027-07-02");
  await c.query("insert into public.booking_guests (booking_id, name, phone) values ($1, 'عميل', '0500000000')", [bk.id]);
  const rows = await as(c, null, async () => ({
    b: (await c.query("select id from public.bookings")).rows,
    g: (await c.query("select booking_id from public.booking_guests")).rows,
  }));
  expect(rows).toEqual({ b: [], g: [] });
});

test("otp_verifications are invisible to clients", async () => {
  await c.query("insert into public.otp_verifications (phone, code_hash, purpose, expires_at) values ('0500000000', 'x', 'booking', now() + interval '5 min')");
  const owner = await createUser(c, { role: "owner" });
  await expectDenied(as(c, owner, () => c.query("select * from public.otp_verifications")));
  await expectDenied(as(c, null, () => c.query("select * from public.otp_verifications")));
});

test("reference format", async () => {
  const { pid } = await freshProperty();
  const bk = await insertBooking(c, pid, "2027-08-01", "2027-08-02");
  expect(bk.reference).toMatch(/^JLT-[A-HJ-NP-Z2-9]{6}$/);
});

test("stay must be a [) range", async () => {
  const { pid } = await freshProperty();
  await expectError(
    c.query(
      "insert into public.bookings (property_id, stay, nights, subtotal, total, status) values ($1, tstzrange('2027-09-01 16:00+03', '2027-09-02 12:00+03', '[]'), 1, 1, 1, 'confirmed')",
      [pid],
    ),
    "23514",
  );
});

test("owner cannot move hold expiry or creation time", async () => {
  const { owner, pid } = await freshProperty();
  const bk = await insertBooking(c, pid, "2027-09-05", "2027-09-06", "pending_approval");
  await expectError(as(c, owner, () => c.query("update public.bookings set hold_expires_at = '2099-01-01' where id = $1", [bk.id])), "OWNER_FORBIDDEN_FIELD");
  await expectError(as(c, owner, () => c.query("update public.bookings set created_at = '2000-01-01' where id = $1", [bk.id])), "OWNER_FORBIDDEN_FIELD");
});

test("owner manual booking cannot be inserted as paid or test", async () => {
  const { owner, pid } = await freshProperty();
  const insert = (payment: string, isTest: boolean) =>
    as(c, owner, () =>
      c.query(
        `insert into public.bookings (property_id, stay, nights, subtotal, total, status, source, payment_status, is_test)
         values ($1, tstzrange('2027-09-10 16:00+03', '2027-09-11 12:00+03'), 1, 1, 1, 'confirmed', 'owner_manual', $2, $3)`,
        [pid, payment, isTest],
      ),
    );
  await expectError(insert("paid", false), "OWNER_FORBIDDEN_FIELD");
  await expectError(insert("unpaid", true), "OWNER_FORBIDDEN_FIELD");
});
