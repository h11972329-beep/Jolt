import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, db, expectDenied, expectError } from "./helpers";
import { guestOtp, guestPhone, premiumOwnerWithEnabledService, type Market } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key = 'services_marketplace'");
  await c?.end();
});

const inHours = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();

async function order(m: Market, at = inHours(2)) {
  const ph = guestPhone();
  const code = await guestOtp(c, ph);
  const { rows } = await as(c, null, () => c.query("select * from public.create_service_order_qr($1, $2, $3, 'cash', 'سارة', $4, $5, null)",
    [m.prop, m.serviceId, at, ph, code]));
  const o = (await c.query("select id, total from public.service_orders where tracking_token = $1", [rows[0].tracking_token])).rows[0];
  return { token: rows[0].tracking_token as string, id: o.id as string, total: Number(o.total) };
}
const dep = async (id: string) => (await c.query("select * from public.order_deposits where order_id = $1", [id])).rows[0];
const view = async (token: string) => (await as(c, null, () => c.query("select public.order_deposit($1) d", [token]))).rows[0].d;
const receipt = (token: string, id: string) =>
  asService(c, () => c.query("select public.submit_order_deposit_receipt($1, $2) r", [token, `service-deposits/${id}/1.jpg`]));
const admin = (m: Market, id: string, action: string, note: string | null = null) =>
  as(c, m.admin, () => c.query("select public.admin_order_deposit_action($1, $2, $3)", [id, action, note]));
const act = (m: Market, id: string, action: string) =>
  as(c, m.provider.user, () => c.query("select public.provider_order_action($1, $2, null)", [id, action]));

async function depositMarket() {
  const m = await premiumOwnerWithEnabledService(c);
  await as(c, m.provider.user, () => c.query("update public.service_providers set deposit_required = true where id = $1", [m.provider.providerId]));
  return m;
}

test("an order from a provider who asks for a deposit gets one, with Jolt's account; others do not", async () => {
  const plain = await premiumOwnerWithEnabledService(c);
  expect(await dep((await order(plain)).id)).toBeUndefined();

  const m = await depositMarket();
  const o = await order(m);
  const s = (await c.query("select amount, iban from public.service_deposit_settings")).rows[0];
  const d = await dep(o.id);
  expect(d).toMatchObject({ status: "awaiting_receipt", amount: String(Math.min(Number(s.amount), o.total)) });
  expect(d.account.iban).toBe(s.iban);
  const v = await view(o.token);
  expect(v).toMatchObject({ amount: Number(d.amount), status: "awaiting_receipt", receipt: false, can_report: false });
  expect(v.account.iban).toBe(s.iban);
  expect(await view("0".repeat(48))).toBeNull();
});

test("receipt: only through the server, with the order's own path; the admin confirms it", async () => {
  const m = await depositMarket();
  const o = await order(m);
  await expectDenied(as(c, null, () => c.query("select public.submit_order_deposit_receipt($1, $2)", [o.token, `service-deposits/${o.id}/1.jpg`])));
  await expectError(asService(c, () => c.query("select public.submit_order_deposit_receipt($1, $2)", [o.token, "service-deposits/other/1.jpg"])), "RECEIPT_INVALID");
  expect((await receipt(o.token, o.id)).rows[0].r).toBe("received");
  expect(await dep(o.id)).toMatchObject({ status: "received", confirmed_at: null });
  await expectError(as(c, m.provider.user, () => c.query("select public.admin_order_deposit_action($1, 'confirm', null)", [o.id])), "NOT_FOUND");
  await admin(m, o.id, "confirm");
  expect((await dep(o.id)).confirmed_at).not.toBeNull();
  await expectError(receipt(o.token, o.id), "RECEIPT_LOCKED");
  // The provider reads its own order's deposit; another provider does not.
  const seen = await as(c, m.provider.user, () => c.query("select status from public.order_deposits where order_id = $1", [o.id]));
  expect(seen.rows).toEqual([{ status: "received" }]);
  const other = await premiumOwnerWithEnabledService(c);
  expect((await as(c, other.provider.user, () => c.query("select 1 from public.order_deposits where order_id = $1", [o.id]))).rows).toEqual([]);
});

test("a rejected order: refund due when a receipt was sent, void when not; the admin refunds", async () => {
  const m = await depositMarket();
  const a = await order(m);
  await receipt(a.token, a.id);
  await act(m, a.id, "reject");
  expect((await dep(a.id)).status).toBe("refund_due");
  await expectError(admin(m, a.id, "refund"), "NOT_CONFIRMED");
  await admin(m, a.id, "confirm");
  await admin(m, a.id, "refund");
  expect(await dep(a.id)).toMatchObject({ status: "refunded" });
  expect((await c.query("select 1 from public.notifications where type = 'service_deposit_refunded' and payload->>'token' = $1", [a.token])).rows).toHaveLength(1);

  const b = await order(m);
  await act(m, b.id, "reject");
  expect((await dep(b.id)).status).toBe("void");
});

test("completed: release due to the provider; late over an hour: the guest asks for a refund", async () => {
  const m = await depositMarket();
  const a = await order(m);
  await receipt(a.token, a.id);
  await admin(m, a.id, "confirm");
  for (const s of ["accept", "on_the_way", "arrived", "complete"]) await act(m, a.id, s);
  expect((await dep(a.id)).status).toBe("release_due");
  await admin(m, a.id, "release");
  expect((await dep(a.id)).status).toBe("released");

  const b = await order(m, inHours(0.05));
  await receipt(b.token, b.id);
  await act(m, b.id, "accept");
  await expectError(as(c, null, () => c.query("select public.report_order_late($1, null)", [b.token])), "TOO_EARLY");
  await c.query("update public.service_orders set scheduled_at = now() - interval '61 minutes' where id = $1", [b.id]);
  expect((await view(b.token)).can_report).toBe(true);
  await as(c, null, () => c.query("select public.report_order_late($1, 'لم يصل')", [b.token]));
  expect(await dep(b.id)).toMatchObject({ status: "refund_requested", refund_reason: "لم يصل" });
  await expectError(admin(m, b.id, "deny_refund", null), "NOTE_REQUIRED");
  await admin(m, b.id, "deny_refund", "وصل في الوقت حسب المحادثة");
  expect((await dep(b.id)).status).toBe("received");
});

test("settings: only admins read and change them; providers can't touch another's deposit flag", async () => {
  const m = await depositMarket();
  await expectDenied(as(c, null, () => c.query("select * from public.service_deposit_settings")));
  expect((await as(c, m.provider.user, () => c.query("select * from public.service_deposit_settings"))).rows).toEqual([]);
  await expectError(as(c, m.admin, () => c.query("select public.admin_save_deposit_settings(true, 5, 'SA1236036036040788795786', 'Ali', 'بنك D360')")), "AMOUNT_INVALID");
  await as(c, m.admin, () => c.query("select public.admin_save_deposit_settings(true, 7500, 'SA1236036036040788795786', 'Ali', 'بنك D360')"));
  expect((await as(c, null, () => c.query("select public.service_deposit_terms() t"))).rows[0].t).toMatchObject({ active: true, amount: 7500 });
  const other = await premiumOwnerWithEnabledService(c);
  const r = await as(c, other.provider.user, () => c.query("update public.service_providers set deposit_required = true where id = $1", [m.provider.providerId]));
  expect(r.rowCount).toBe(0);
  await as(c, m.admin, () => c.query("select public.admin_save_deposit_settings(true, 5000, 'SA1236036036040788795786', 'Ali', 'بنك D360')"));
});
