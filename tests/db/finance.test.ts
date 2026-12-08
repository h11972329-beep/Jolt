import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, asService, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

function txn(entries: { account: string; amount: number }[]) {
  return JSON.stringify({ entries: entries.map((e) => ({ ...e, ref_type: "test", memo: "اختبار" })), is_test: true });
}

test("seeded global commission rule needs review and sums to 10000", async () => {
  const { rows } = await c.query("select provider_pct, owner_pct, platform_pct, needs_review from public.commission_rules where scope = 'global'");
  expect(rows).toEqual([{ provider_pct: 7333, owner_pct: 2667, platform_pct: 0, needs_review: true }]);
});

test("commission rule must sum to 10000", async () => {
  await expectError(
    c.query("insert into public.commission_rules (scope, provider_pct, owner_pct, platform_pct) values ('global', 7000, 2000, 0)"),
    "23514",
  );
});

test("service role posts a balanced ledger transaction", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await asService(c, async () =>
    (await c.query("select public.post_ledger($1::jsonb) id", [txn([{ account: "gateway", amount: -8000 }, { account: `owner:${owner}`, amount: 8000 }])])).rows[0].id,
  );
  const { rows } = await c.query("select count(*)::int n, sum(amount)::int s from public.ledger_entries where txn_id = $1", [id]);
  expect(rows[0]).toEqual({ n: 2, s: 0 });
});

test("ledger rejects unbalanced txn", async () => {
  await expectError(
    asService(c, () => c.query("select public.post_ledger($1::jsonb)", [txn([{ account: "gateway", amount: -100 }, { account: "platform", amount: 90 }])])),
    "LEDGER_UNBALANCED",
  );
});

test("ledger rejects single-entry txn", async () => {
  await expectError(asService(c, () => c.query("select public.post_ledger($1::jsonb)", [txn([{ account: "platform", amount: 0 }])])), "LEDGER_UNBALANCED");
});

test("ledger rows cannot be updated or deleted even by superuser", async () => {
  const id = await asService(c, async () =>
    (await c.query("select public.post_ledger($1::jsonb) id", [txn([{ account: "gateway", amount: -1 }, { account: "platform", amount: 1 }])])).rows[0].id,
  );
  await expectError(c.query("update public.ledger_entries set amount = 5 where txn_id = $1", [id]), "APPEND_ONLY");
  await expectError(c.query("delete from public.ledger_entries where txn_id = $1", [id]), "APPEND_ONLY");
});

test("authenticated cannot call post_ledger", async () => {
  const owner = await createUser(c, { role: "owner" });
  await expectDenied(
    as(c, owner, () => c.query("select public.post_ledger($1::jsonb)", [txn([{ account: `owner:${owner}`, amount: 1 }, { account: "platform", amount: -1 }])])),
  );
});

test("authenticated cannot insert ledger rows directly", async () => {
  const owner = await createUser(c, { role: "owner" });
  await expectDenied(
    as(c, owner, () =>
      c.query("insert into public.ledger_entries (txn_id, account, amount) values (gen_random_uuid(), $1, 100000)", [`owner:${owner}`]),
    ),
  );
});

test("owner sees only own ledger lines via my_ledger", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  await asService(c, () =>
    c.query("select public.post_ledger($1::jsonb)", [txn([{ account: `owner:${a}`, amount: 500 }, { account: `owner:${b}`, amount: 700 }, { account: "gateway", amount: -1200 }])]),
  );
  const rows = await as(c, a, async () => (await c.query("select account, amount::int from public.my_ledger")).rows);
  expect(rows).toEqual([{ account: `owner:${a}`, amount: 500 }]);
  const raw = await as(c, a, async () => (await c.query("select * from public.ledger_entries")).rows);
  expect(raw).toEqual([]);
});

test("admin reads the whole ledger", async () => {
  const admin = await createUser(c, { role: "owner" });
  await makeAdmin(c, admin);
  const n = await as(c, admin, async () => (await c.query("select count(*)::int n from public.ledger_entries")).rows[0].n);
  expect(n).toBeGreaterThan(0);
});

test("invalid IBAN rejected", async () => {
  const owner = await createUser(c, { role: "owner" });
  await expectError(
    as(c, owner, () =>
      c.query("insert into public.bank_accounts (holder_type, holder_id, bank_name, iban, beneficiary_name) values ('owner', $1, 'الراجحي', 'SA12', 'اسم')", [owner]),
    ),
    "23514",
  );
});

test("owner cannot self-verify bank account", async () => {
  const owner = await createUser(c, { role: "owner" });
  const { rows } = await as(c, owner, () =>
    c.query(
      "insert into public.bank_accounts (holder_type, holder_id, bank_name, iban, beneficiary_name) values ('owner', $1, 'الراجحي', 'SA0380000000608010167519', 'اسم') returning id",
      [owner],
    ),
  );
  await expectError(
    as(c, owner, () => c.query("update public.bank_accounts set verification_status = 'verified' where id = $1", [rows[0].id])),
    "ADMIN_ONLY_FIELD",
  );
});

test("owner B cannot read owner A bank account", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  await as(c, a, () =>
    c.query(
      "insert into public.bank_accounts (holder_type, holder_id, bank_name, iban, beneficiary_name) values ('owner', $1, 'الأهلي', 'SA4420000001234567891234', 'اسم')",
      [a],
    ),
  );
  const rows = await as(c, b, async () => (await c.query("select * from public.bank_accounts where holder_id = $1", [a])).rows);
  expect(rows).toEqual([]);
});

test("duplicate bank_txn_id on receipts rejected", async () => {
  const pay = await c.query("insert into public.payments (gateway, purpose, amount, status, is_test) values ('bank_transfer', 'booking', 100000, 'receipt_review', true) returning id");
  const txnId = `TXN-${Date.now()}-${Math.random()}`;
  await c.query("insert into public.transfer_receipts (payment_id, file_path, bank_txn_id) values ($1, 'r/1.jpg', $2)", [pay.rows[0].id, txnId]);
  await expectError(c.query("insert into public.transfer_receipts (payment_id, file_path, bank_txn_id) values ($1, 'r/2.jpg', $2)", [pay.rows[0].id, txnId]), "23505");
});

test("only admins manage commission rules", async () => {
  const owner = await createUser(c, { role: "owner" });
  await expectDenied(
    as(c, owner, () => c.query("insert into public.commission_rules (scope, provider_pct, owner_pct, platform_pct) values ('global', 5000, 5000, 0)")),
  );
});

test("payouts visible to their beneficiary only", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  await c.query("insert into public.payouts (beneficiary_type, beneficiary_id, amount, method) values ('owner', $1, 7800, 'bank_transfer')", [a]);
  const mine = await as(c, a, async () => (await c.query("select amount::int from public.payouts")).rows);
  const theirs = await as(c, b, async () => (await c.query("select amount::int from public.payouts")).rows);
  expect(mine).toEqual([{ amount: 7800 }]);
  expect(theirs).toEqual([]);
});

test("owner cannot read guest IBAN on refunds or raw gateway payloads", async () => {
  const owner = await createUser(c, { role: "owner" });
  const city = (await c.query("select id from public.cities limit 1")).rows[0].id;
  const prop = (await c.query("insert into public.properties (owner_id, slug, name, city_id) values ($1, $2, 'x', $3) returning id", [owner, `fin-${Date.now()}`, city])).rows[0].id;
  const pay = (await c.query("insert into public.payments (gateway, purpose, property_id, amount, status, raw) values ('bank_transfer', 'booking', $1, 100, 'paid', '{\"secret\":1}') returning id", [prop])).rows[0].id;
  await c.query("insert into public.refunds (payment_id, amount, reason, customer_iban) values ($1, 100, 'إلغاء', 'SA0380000000608010167519')", [pay]);
  await expectDenied(as(c, owner, () => c.query("select customer_iban from public.refunds")));
  await expectDenied(as(c, owner, () => c.query("select raw from public.payments")));
  const ok = await as(c, owner, async () => (await c.query("select amount::int from public.refunds")).rows);
  expect(ok).toEqual([{ amount: 100 }]);
});
