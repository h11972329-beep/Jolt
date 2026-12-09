import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectDenied, expectError } from "./helpers";
import { guestOtp, guestPhone, onlineOrder, paidReadyBooking, payTarget, premiumOwnerWithEnabledService, type Market } from "./fixtures";

let c: pg.Client;
let hasStorage = false;
beforeAll(async () => {
  c = await db();
  hasStorage = (await c.query("select to_regclass('storage.objects') is not null as ok")).rows[0].ok;
});
afterAll(async () => {
  await c?.query("update public.feature_flags set enabled = false where key in ('stay_bookings', 'online_payments', 'services_marketplace')");
  await c?.end();
});

const IBAN = "SA0380000000608010167519";
const act = (who: string, id: string, action: string) =>
  as(c, who, () => c.query("select public.provider_order_action($1, $2, null) r", [id, action]));
const walk = async (who: string, id: string) => {
  for (const a of ["accept", "on_the_way", "arrived", "complete"]) await act(who, id, a);
};
/** Ledger lines of these accounts dated `days` days ago (the ledger is append-only, so bypass its triggers). */
async function age(accounts: string[], days = 4) {
  await c.query("set session_replication_role = replica");
  await c.query(`update public.ledger_entries set created_at = created_at - make_interval(days => $2) where account = any($1)`, [accounts, days]);
  await c.query("set session_replication_role = origin");
}
const balance = async (who: string) => as(c, who, async () => (await c.query("select public.my_balance() b")).rows[0].b);
const admin = (who: string, sql: string, args: unknown[]) => as(c, who, () => c.query(sql, args));

/** A provider with a completed paid online order (net 26324) and a completed cash order (receivable −8001). */
async function providerWithEarnings(): Promise<{ m: Market; online: string; payment: string }> {
  const m = await premiumOwnerWithEnabledService(c);
  const o = await onlineOrder(c, m);
  const { payment } = await payTarget(c, "service_order", o.token, o.amount, 875);
  await walk(m.provider.user, o.id);
  const ph = guestPhone();
  const code = await guestOtp(c, ph);
  const cash = (await as(c, null, () => c.query("select * from public.create_service_order_qr($1, $2, $3, 'cash', 'سارة', $4, $5, null, false)",
    [m.prop, m.serviceId, new Date(Date.now() + 3 * 3600e3).toISOString(), ph, code]))).rows[0];
  const cashId = (await c.query("select id from public.service_orders where tracking_token = $1", [cash.tracking_token])).rows[0].id;
  await walk(m.provider.user, cashId);
  return { m, online: o.id, payment };
}
const providerAccounts = (m: Market) => [`provider:${m.provider.providerId}`, `cash_receivable:${m.provider.providerId}`];
async function bankAccount(user: string, type: "owner" | "provider", holder: string): Promise<string> {
  return (await as(c, user, () => c.query(
    "insert into public.bank_accounts (holder_type, holder_id, bank_name, iban, beneficiary_name) values ($1, $2, 'الراجحي', $3, 'مؤسسة المرح') returning id",
    [type, holder, IBAN]))).rows[0].id;
}
const payoutsOf = async (id: string) =>
  (await c.query("select * from public.payouts where beneficiary_id = $1 and status in ('pending', 'approved') order by created_at", [id])).rows;
const generate = () => asService(c, async () => (await c.query("select public.generate_payouts() n")).rows[0].n);

test("balances age for 3 days", async () => {
  const b = await paidReadyBooking(c);
  const { payment } = await payTarget(c, "booking", b.token, b.amount, 1000);
  await c.query("update public.bookings set stay = tstzrange(now() - interval '2 days', now() - interval '1 hour', '[)') where id = $1", [b.id]);
  await asService(c, () => c.query("select public.complete_finished_stays()"));
  const net = b.amount - 1000;
  expect(await balance(b.owner)).toMatchObject({ pending: net, available: 0, frozen: 0, in_payouts: 0 });
  await age([`owner:${b.owner}`]);
  expect(await balance(b.owner)).toMatchObject({ pending: 0, available: net });
  expect(payment).toBeTruthy();
});

test("a provider's cash receivable nets against earnings", async () => {
  const { m } = await providerWithEarnings();
  await age(providerAccounts(m));
  expect(await balance(m.provider.user)).toMatchObject({ available: 18323, pending: 0 });
});

test("payouts are generated only for verified accounts with a positive available", async () => {
  const { m } = await providerWithEarnings();
  await age(providerAccounts(m));
  const acct = await bankAccount(m.provider.user, "provider", m.provider.providerId);
  await generate();
  expect(await payoutsOf(m.provider.providerId)).toEqual([]);

  await admin(m.admin, "select public.admin_verify_bank_account($1, 'verified')", [acct]);
  await generate();
  const [p] = await payoutsOf(m.provider.providerId);
  expect(p).toMatchObject({ status: "pending", amount: "18323", beneficiary_type: "provider", method: "bank_transfer", bank_account_id: acct });
  expect(p.bank_account_snapshot).toMatchObject({ iban: IBAN });
  expect(p.breakdown).toEqual(expect.arrayContaining([
    { account: `provider:${m.provider.providerId}`, amount: 26324 },
    { account: `cash_receivable:${m.provider.providerId}`, amount: -8001 },
  ]));
  expect(p.breakdown.reduce((s: number, x: { amount: number }) => s + x.amount, 0)).toBe(18323);
  expect(await balance(m.provider.user)).toMatchObject({ available: 0, in_payouts: 18323 });
  await generate();
  expect(await payoutsOf(m.provider.providerId)).toHaveLength(1);
});

async function generatedPayout() {
  const r = await providerWithEarnings();
  await age(providerAccounts(r.m));
  const acct = await bankAccount(r.m.provider.user, "provider", r.m.provider.providerId);
  await admin(r.m.admin, "select public.admin_verify_bank_account($1, 'verified')", [acct]);
  await generate();
  const [p] = await payoutsOf(r.m.provider.providerId);
  return { ...r, acct, payout: p.id as string };
}

test("approval re-checks the bank account", async () => {
  const g = await generatedPayout();
  await as(c, g.m.provider.user, () => c.query("update public.bank_accounts set iban = 'SA4420000001234567891234' where id = $1", [g.acct]));
  await expectError(admin(g.m.admin, "select public.admin_payout_action($1, 'approve', null)", [g.payout]), "BANK_ACCOUNT_CHANGED");
  await admin(g.m.admin, "select public.admin_verify_bank_account($1, 'verified')", [g.acct]);
  await expectError(admin(g.m.admin, "select public.admin_payout_action($1, 'approve', null)", [g.payout]), "BANK_ACCOUNT_CHANGED");
});

test("sending a payout posts the ledger and empties the balance", async () => {
  const g = await generatedPayout();
  await expectError(admin(g.m.admin, "select public.admin_payout_action($1, 'sent', 'TRX-1')", [g.payout]), "BAD_TRANSITION");
  await admin(g.m.admin, "select public.admin_payout_action($1, 'approve', null)", [g.payout]);
  await expectError(admin(g.m.admin, "select public.admin_payout_action($1, 'sent', '  ')", [g.payout]), "REFERENCE_REQUIRED");
  await admin(g.m.admin, "select public.admin_payout_action($1, 'sent', 'TRX-1')", [g.payout]);
  const lines = (await c.query("select account, amount::int from public.ledger_entries where ref_type = 'payout' and ref_id = $1 order by amount", [g.payout])).rows;
  expect(lines).toEqual(expect.arrayContaining([
    { account: `provider:${g.m.provider.providerId}`, amount: -26324 },
    { account: `cash_receivable:${g.m.provider.providerId}`, amount: 8001 },
    { account: "gateway", amount: 18323 },
  ]));
  expect(lines).toHaveLength(3);
  const p = (await c.query("select status, bank_reference from public.payouts where id = $1", [g.payout])).rows[0];
  expect(p).toEqual({ status: "sent", bank_reference: "TRX-1" });
  expect(await balance(g.m.provider.user)).toMatchObject({ available: 0, in_payouts: 0, pending: 0 });
  expect((await c.query("select 1 from public.notifications where user_id = $1 and type = 'payout_sent'", [g.m.provider.user])).rowCount).toBe(1);
  await generate();
  expect(await payoutsOf(g.m.provider.providerId)).toEqual([]);
});

test("open disputes freeze", async () => {
  const r = await providerWithEarnings();
  await age(providerAccounts(r.m));
  const acct = await bankAccount(r.m.provider.user, "provider", r.m.provider.providerId);
  await admin(r.m.admin, "select public.admin_verify_bank_account($1, 'verified')", [acct]);
  const dispute = (await admin(r.m.admin, "select public.admin_open_dispute($1, 'اعتراض من البنك') d", [r.payment])).rows[0].d;
  expect(await balance(r.m.provider.user)).toMatchObject({ frozen: 26324, available: -8001 });
  await generate();
  expect(await payoutsOf(r.m.provider.providerId)).toEqual([]);
  await admin(r.m.admin, "select public.admin_resolve_dispute($1, 'won')", [dispute]);
  expect(await balance(r.m.provider.user)).toMatchObject({ frozen: 0, available: 18323 });
  expect((await c.query("select status from public.payments where id = $1", [r.payment])).rows[0].status).toBe("paid");
});

test("a dispute opened after generation blocks the payout's approval", async () => {
  const g = await generatedPayout();
  await admin(g.m.admin, "select public.admin_open_dispute($1, null)", [g.payment]);
  await expectError(admin(g.m.admin, "select public.admin_payout_action($1, 'approve', null)", [g.payout]), "FUNDS_CHANGED");
});

test("a lost dispute reverses the earning", async () => {
  const b = await paidReadyBooking(c);
  const { payment } = await payTarget(c, "booking", b.token, b.amount, 1000);
  await c.query("update public.bookings set stay = tstzrange(now() - interval '2 days', now() - interval '1 hour', '[)') where id = $1", [b.id]);
  await asService(c, () => c.query("select public.complete_finished_stays()"));
  const adminUser = await createUser(c, { role: "owner" });
  await c.query("insert into public.user_roles (user_id, role_id) select $1, id from public.roles where key = 'super_admin'", [adminUser]);
  const d = (await admin(adminUser, "select public.admin_open_dispute($1, null) d", [payment])).rows[0].d;
  await admin(adminUser, "select public.admin_resolve_dispute($1, 'lost')", [d]);
  expect((await c.query("select status from public.payments where id = $1", [payment])).rows[0].status).toBe("refunded");
  const sums = (await c.query("select account, sum(amount)::int s from public.ledger_entries where ref_id = $1 group by account order by account", [payment])).rows;
  // paid: gateway −(A−F), fees −F, guest_funds +A; earned and its reversal cancel; chargeback: guest_funds −A, gateway +A.
  expect(sums).toEqual([
    { account: "fees", s: -1000 },
    { account: "gateway", s: 1000 },
    { account: "guest_funds", s: 0 },
    { account: `owner:${b.owner}`, s: 0 },
  ]);
  expect(await balance(b.owner)).toMatchObject({ pending: 0, available: 0, frozen: 0 });
});

test("manual payment confirms a booking with no fee", async () => {
  const b = await paidReadyBooking(c, { mode: "instant" });
  const adminUser = await createUser(c, { role: "owner" });
  await c.query("insert into public.user_roles (user_id, role_id) select $1, id from public.roles where key = 'super_admin'", [adminUser]);
  const pid = (await admin(adminUser, "select public.admin_record_manual_payment($1, 'BANK-77-' || $2) p", [b.id, Date.now()])).rows[0].p;
  const p = (await c.query("select gateway, status, fee_amount::int, verified_by from public.payments where id = $1", [pid])).rows[0];
  expect(p).toEqual({ gateway: "manual", status: "paid", fee_amount: 0, verified_by: adminUser });
  expect((await c.query("select status, payment_status from public.bookings where id = $1", [b.id])).rows[0]).toEqual({ status: "confirmed", payment_status: "paid" });
  await expectError(admin(adminUser, "select public.admin_record_manual_payment($1, 'BANK-78-' || $2)", [b.id, Date.now()]), "NOT_PAYABLE");

  // An offline request (pending_approval, unpaid) is marked paid and still waits for the owner.
  const ph = guestPhone();
  const code = await guestOtp(c, ph);
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const req = (await as(c, null, () => c.query("select * from public.create_booking_request($1, $2, $3, null, 'سارة', $4, $5, 2, null, false)",
    [b.prop, day(80), day(81), ph, code]))).rows[0];
  const rid = (await c.query("select id from public.bookings where tracking_token = $1", [req.tracking_token])).rows[0].id;
  await admin(adminUser, "select public.admin_record_manual_payment($1, 'BANK-79-' || $2)", [rid, Date.now()]);
  expect((await c.query("select status, payment_status from public.bookings where id = $1", [rid])).rows[0]).toEqual({ status: "pending_approval", payment_status: "paid" });

  // Refunding a manual payment is done by the admin with a bank reference.
  await as(c, b.owner, () => c.query("select public.owner_decide_booking($1, 'reject', null)", [rid]));
  const refund = (await c.query("select r.id from public.refunds r join public.payments p on p.id = r.payment_id where p.booking_id = $1", [rid])).rows[0].id;
  expect((await asService(c, () => c.query("select * from public.pending_refunds(null) where refund_id = $1", [refund]))).rowCount).toBe(0);
  await expectError(admin(adminUser, "select public.admin_mark_manual_refund($1, '')", [refund]), "REFERENCE_REQUIRED");
  await admin(adminUser, "select public.admin_mark_manual_refund($1, 'BANK-OUT-1')", [refund]);
  expect((await c.query("select status, bank_reference from public.refunds where id = $1", [refund])).rows[0]).toEqual({ status: "sent", bank_reference: "BANK-OUT-1" });
});

test("a provider's receivable settlement is recorded by the admin", async () => {
  const r = await providerWithEarnings();
  await admin(r.m.admin, "select public.admin_record_receivable_payment($1, 8001, 'TRX-R1')", [r.m.provider.providerId]);
  await age(providerAccounts(r.m));
  expect(await balance(r.m.provider.user)).toMatchObject({ available: 26324 });
  await expectError(admin(r.m.admin, "select public.admin_record_receivable_payment($1, 0, 'x')", [r.m.provider.providerId]), "AMOUNT_INVALID");
});

test("admins only", async () => {
  const owner = await createUser(c, { role: "owner" });
  const x = "00000000-0000-0000-0000-000000000000";
  const calls: [string, unknown[]][] = [
    ["select public.admin_payout_action($1, 'approve', null)", [x]],
    ["select public.admin_verify_bank_account($1, 'verified')", [x]],
    ["select public.admin_open_dispute($1, null)", [x]],
    ["select public.admin_resolve_dispute($1, 'won')", [x]],
    ["select public.admin_record_manual_payment($1, 'r')", [x]],
    ["select public.admin_mark_manual_refund($1, 'r')", [x]],
    ["select public.admin_record_receivable_payment($1, 1, 'r')", [x]],
  ];
  for (const [sql, args] of calls) {
    await expectError(as(c, owner, () => c.query(sql, args)), "NOT_ALLOWED");
    await expectDenied(as(c, null, () => c.query(sql, args)));
  }
  await expectDenied(as(c, null, () => c.query("select public.my_balance()")));
  await expectDenied(as(c, owner, () => c.query("select public.generate_payouts()")));
});

test("holders see only their own balance and payouts", async () => {
  const g = await generatedPayout();
  const other = await premiumOwnerWithEnabledService(c);
  expect(await balance(other.provider.user)).toMatchObject({ available: 0, pending: 0 });
  expect((await as(c, other.provider.user, () => c.query("select * from public.payouts where id = $1", [g.payout]))).rowCount).toBe(0);
  expect((await as(c, g.m.provider.user, () => c.query("select * from public.payouts where id = $1", [g.payout]))).rowCount).toBe(1);
  expect((await as(c, g.m.provider.user, () => c.query("update public.payouts set status = 'sent' where id = $1", [g.payout]))).rowCount).toBe(0);
});

test("bank-docs objects are private to the holder and admins", async () => {
  if (!hasStorage) return;
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const adminUser = await createUser(c, { role: "owner" });
  await c.query("insert into public.user_roles (user_id, role_id) select $1, id from public.roles where key = 'super_admin'", [adminUser]);
  expect((await c.query("select public from storage.buckets where id = 'bank-docs'")).rows[0].public).toBe(false);
  await as(c, a, () => c.query("insert into storage.objects (bucket_id, name) values ('bank-docs', $1)", [`owner/${a}/iban.pdf`]));
  await expectDenied(as(c, b, () => c.query("insert into storage.objects (bucket_id, name) values ('bank-docs', $1)", [`owner/${a}/x.pdf`])));
  await expectDenied(as(c, null, () => c.query("insert into storage.objects (bucket_id, name) values ('bank-docs', $1)", [`owner/${a}/y.pdf`])));
  expect((await as(c, b, () => c.query("select 1 from storage.objects where bucket_id = 'bank-docs' and name = $1", [`owner/${a}/iban.pdf`]))).rowCount).toBe(0);
  expect((await as(c, adminUser, () => c.query("select 1 from storage.objects where bucket_id = 'bank-docs' and name = $1", [`owner/${a}/iban.pdf`]))).rowCount).toBe(1);
  expect((await as(c, a, () => c.query("select 1 from storage.objects where bucket_id = 'bank-docs' and name = $1", [`owner/${a}/iban.pdf`]))).rowCount).toBe(1);
});
