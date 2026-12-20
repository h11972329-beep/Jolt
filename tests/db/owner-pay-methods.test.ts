import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectDenied, expectError } from "./helpers";
import { completeProperty } from "./fixtures";

let c: pg.Client;
beforeAll(async () => {
  c = await db();
  await c.query("update public.feature_flags set enabled = true where key = 'stay_bookings'");
});
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key = 'stay_bookings'");
  await c?.end();
});

const ORIGIN = Date.UTC(2027, 2, 3);
const WEEK = 7 * 86400000;
const SHIFT = Math.ceil((Date.now() + 45 * 86400000 - ORIGIN) / WEEK) * WEEK;
const D = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + SHIFT).toISOString().slice(0, 10);
let phoneSeq = 20000000 + (Date.now() % 70000000);
const newPhone = () => `05${String(phoneSeq++).padStart(8, "0")}`;
const IBAN = "SA0380000000608010167519";

async function chalet(owner: string): Promise<string> {
  const id = await completeProperty(c, owner);
  await c.query("update public.users set phone = '0555555555' where id = $1", [owner]);
  await c.query("update public.properties set status = 'active', bookings_enabled = true, booking_unit = 'night' where id = $1", [id]);
  return id;
}
const settings = (owner: string, id: string, a: { cash?: boolean; deposit?: boolean; transfer?: boolean; percent?: number; iban?: string | null; platform?: boolean }) =>
  as(c, owner, () => c.query("select public.owner_save_payment_settings($1, $2, $3, $4, $5, 'علي محمد', 'بنك D360', $6, $7)",
    [id, a.cash ?? true, a.deposit ?? false, a.percent ?? 30, a.iban === undefined ? IBAN : a.iban, a.platform ?? false, a.transfer ?? false]));
const options = async (id: string) => (await as(c, null, () => c.query("select public.property_pay_options($1) o", [id]))).rows[0].o;
async function request(id: string, inDate: string, outDate: string): Promise<string> {
  const phone = newPhone();
  await asService(c, () => c.query("select public.request_otp($1)", [phone]));
  const code = (await c.query("select payload->>'code' code from public.notifications where phone = $1 and type = 'otp' order by created_at desc limit 1", [phone])).rows[0].code;
  const { rows } = await as(c, null, () => c.query("select * from public.create_booking_request($1, $2, $3, null, 'سارة', $4, $5, 2, null)", [id, inDate, outDate, phone, code]));
  return rows[0].tracking_token;
}
const choose = (token: string, method: string) => asService(c, () => c.query("select public.set_booking_pay_method($1, $2) d", [token, method])).then((r) => r.rows[0].d);

test("a chalet with no settings takes cash only; the owner chooses methods and the deposit account", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await chalet(owner);
  expect(await options(id)).toEqual({ cash: true, deposit: false, transfer: false, deposit_percent: 30, platform: false, configured: false });
  await settings(owner, id, { cash: true, deposit: true, percent: 50, iban: "sa03 8000 0000 6080 1016 7519" });
  expect(await options(id)).toEqual({ cash: true, deposit: true, transfer: false, deposit_percent: 50, platform: false, configured: true });
  expect((await c.query("select iban from public.property_payment_settings where property_id = $1", [id])).rows[0].iban).toBe(IBAN);

  await expectError(settings(owner, id, { cash: false, deposit: false }), "PAY_METHOD_REQUIRED");
  await expectError(settings(owner, id, { deposit: true, iban: null }), "DEPOSIT_ACCOUNT_REQUIRED");
  await expectError(settings(owner, id, { deposit: true, iban: "SA12" }), "DEPOSIT_ACCOUNT_REQUIRED");
  await expectError(settings(owner, id, { cash: false, transfer: true, iban: null }), "DEPOSIT_ACCOUNT_REQUIRED");
  await expectError(settings(owner, id, { percent: 5 }), "DEPOSIT_PERCENT_INVALID");
  await expectError(settings(owner, id, { platform: true }), "LICENSE_REQUIRED");
  await c.query("update public.properties set license_approved_at = now() where id = $1", [id]);
  await settings(owner, id, { cash: false, platform: true });
  expect((await options(id)).platform).toBe(true);

  const stranger = await createUser(c, { role: "owner" });
  await expectError(settings(stranger, id, {}), "NOT_FOUND");
  expect((await as(c, stranger, () => c.query("select * from public.property_payment_settings where property_id = $1", [id]))).rowCount).toBe(0);
  await expectDenied(as(c, null, () => c.query("select public.owner_save_payment_settings($1, true, false, 30, null, null, null, false, false)", [id])));
});

test("deposit: the guest sees the owner's account and amount; the receipt confirms the booking; the owner checks it", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await chalet(owner);
  await settings(owner, id, { cash: true, deposit: true, percent: 30 });
  const token = await request(id, D("2027-03-10"), D("2027-03-12"));
  const d = await choose(token, "deposit");
  const total = Number((await c.query("select total from public.bookings where tracking_token = $1", [token])).rows[0].total);
  expect(d).toMatchObject({ method: "deposit", amount: Math.round(total * 0.3), status: "pending_approval", receipt: false,
    account: { iban: IBAN, beneficiary: "علي محمد", bank: "بنك D360" } });
  await expectError(choose(token, "cash"), "NOT_FOUND");

  const bid = (await c.query("select id from public.bookings where tracking_token = $1", [token])).rows[0].id;
  await expectError(asService(c, () => c.query("select public.submit_deposit_receipt($1, 'deposits/other/x.jpg')", [token])), "RECEIPT_INVALID");
  const r = await asService(c, () => c.query("select public.submit_deposit_receipt($1, $2) r", [token, `deposits/${bid}/r1.jpg`]));
  expect(r.rows[0].r).toBe("received");
  // Confirmed at once: the guest is told, the owner is told and checks the transfer.
  expect((await c.query("select status from public.bookings where id = $1", [bid])).rows[0].status).toBe("confirmed");
  expect((await c.query("select count(*)::int n from public.notifications where user_id = $1 and type = 'deposit_receipt'", [owner])).rows[0].n).toBe(1);
  expect((await c.query("select count(*)::int n from public.notifications n join public.booking_guests g on g.phone = n.phone where g.booking_id = $1 and n.type = 'booking_confirmed'", [bid])).rows[0].n).toBe(1);
  const seen = (await as(c, owner, () => c.query("select deposit_receipt_path, pay_method from public.bookings where id = $1", [bid]))).rows[0];
  expect(seen).toEqual({ deposit_receipt_path: `deposits/${bid}/r1.jpg`, pay_method: "deposit" });
  // Until the owner checks it, the guest may replace the receipt.
  expect((await as(c, null, () => c.query("select public.booking_deposit($1) d", [token]))).rows[0].d).toMatchObject({ status: "confirmed", receipt: true, verified: false });
  expect((await asService(c, () => c.query("select public.submit_deposit_receipt($1, $2) r", [token, `deposits/${bid}/r2.jpg`]))).rows[0].r).toBe("replaced");
  const stranger = await createUser(c, { role: "owner" });
  await expectError(as(c, stranger, () => c.query("select public.owner_verify_deposit($1)", [bid])), "NOT_FOUND");
  await as(c, owner, () => c.query("select public.owner_verify_deposit($1)", [bid]));
  const after = (await as(c, null, () => c.query("select public.booking_deposit($1) d", [token]))).rows[0].d;
  expect(after).toMatchObject({ status: "confirmed", receipt: true, verified: true, account: null });
  await expectError(asService(c, () => c.query("select public.submit_deposit_receipt($1, $2)", [token, `deposits/${bid}/r3.jpg`])), "RECEIPT_LOCKED");
  await as(c, owner, () => c.query("select public.owner_decide_booking($1, 'cancel', null)", [bid]));
});

test("full transfer: the whole amount to the owner's account, nothing on arrival; confirmed by the receipt", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await chalet(owner);
  await settings(owner, id, { cash: false, transfer: true });
  expect(await options(id)).toMatchObject({ cash: false, transfer: true, deposit: false });
  const token = await request(id, D("2027-04-07"), D("2027-04-08"));
  const total = Number((await c.query("select total from public.bookings where tracking_token = $1", [token])).rows[0].total);
  expect(await choose(token, "transfer")).toMatchObject({ method: "transfer", amount: total, total });
  const bid = (await c.query("select id from public.bookings where tracking_token = $1", [token])).rows[0].id;
  await asService(c, () => c.query("select public.submit_deposit_receipt($1, $2)", [token, `deposits/${bid}/t.jpg`]));
  expect((await c.query("select status from public.bookings where id = $1", [bid])).rows[0].status).toBe("confirmed");
});

test("a deposit request with no receipt after 2 hours releases its dates; cash requests keep the 24-hour hold", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await chalet(owner);
  await settings(owner, id, { cash: true, deposit: true, transfer: true });
  const dep = await request(id, D("2027-03-17"), D("2027-03-18"));
  await choose(dep, "deposit");
  const cash = await request(id, D("2027-03-24"), D("2027-03-25"));
  await choose(cash, "cash");
  const full = await request(id, D("2027-04-14"), D("2027-04-15"));
  await choose(full, "transfer");
  await c.query("update public.bookings set created_at = now() - interval '3 hours' where tracking_token = any($1)", [[dep, cash, full]]);
  await c.query("select public.expire_stale_bookings()");
  const st = async (t: string) => (await c.query("select status from public.bookings where tracking_token = $1", [t])).rows[0].status;
  expect(await st(dep)).toBe("expired");
  expect(await st(cash)).toBe("pending_approval");
  expect(await st(full)).toBe("expired");
});

test("only methods the chalet accepts; platform only for an online booking; server-only calls", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await chalet(owner);
  const t = await request(id, D("2027-03-31"), D("2027-04-01"));
  await expectError(choose(t, "deposit"), "PAY_METHOD_INVALID");
  await expectError(choose(t, "platform"), "PAY_METHOD_INVALID");
  await expectDenied(as(c, null, () => c.query("select public.set_booking_pay_method($1, 'cash')", [t])));
  await expectDenied(as(c, null, () => c.query("select public.submit_deposit_receipt($1, 'deposits/x/y.jpg')", [t])));
  expect(await choose(t, "cash")).toMatchObject({ method: "cash", amount: null });
});
