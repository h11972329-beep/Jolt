import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError } from "./helpers";
import { approvedSupplier } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const methods = (user: string, p: Record<string, unknown>) => q(user, "select public.save_payment_methods($1)", [p]);
const submit = (user: string, p: Record<string, unknown>) => q(user, "select public.submit_payout_details($1)", [p]);
const settings = async (user: string) => (await q(user, "select public.my_payment_settings() s"))[0].s;
const options = async (supplierId: string) =>
  (await c.query("select public.supplier_payment_options($1) o", [supplierId])).rows[0].o;
const BANK = { iban: "SA03 8000 0000 6080 1016 7519", beneficiary: "مصنع الراحة", bank_name: "بنك الراجحي" };
const LINK = "https://pay.example.com/raha";

test("methods: at least one, deposit needs a pct and a prepay method", async () => {
  const s = await approvedSupplier(c);
  await expectError(methods(s.user, {}), "METHOD_REQUIRED");
  await expectError(methods(s.user, { deposit: true, bank_transfer: true }), "DEPOSIT_PCT");
  await expectError(methods(s.user, { deposit: true, deposit_pct: 95, bank_transfer: true }), "DEPOSIT_PCT");
  await expectError(methods(s.user, { deposit: true, deposit_pct: 30, cash_on_delivery: true }), "DEPOSIT_NEEDS_PREPAY");
  await methods(s.user, { bank_transfer: true, cash_on_delivery: true, deposit: true, deposit_pct: 30 });
  const st = await settings(s.user);
  expect(st.methods).toEqual({ bank_transfer: true, payment_link: false, cash_on_delivery: true, deposit: true });
  expect(st.deposit_pct).toBe(30);
});

test("payout details are validated and wait for admin approval", async () => {
  const s = await approvedSupplier(c);
  await expectError(submit(s.user, { ...BANK, iban: "SA12" }), "IBAN_INVALID");
  await expectError(submit(s.user, { ...BANK, beneficiary: "ا" }), "BENEFICIARY_INVALID");
  await expectError(submit(s.user, { ...BANK, bank_name: "" }), "BANK_INVALID");
  await expectError(submit(s.user, { payment_link: "http://pay.example.com" }), "LINK_INVALID");
  await expectError(submit(s.user, { payment_link: "https://pay example.com" }), "LINK_INVALID");
  await expectError(submit(s.user, {}), "PAYOUT_REQUIRED");
  await submit(s.user, { ...BANK, payment_link: LINK });
  const st = await settings(s.user);
  expect(st.review_status).toBe("pending");
  expect(st.pending).toMatchObject({ iban: "SA0380000000608010167519", beneficiary: "مصنع الراحة", payment_link: LINK });
  expect(st.approved).toEqual({ iban: null, beneficiary: null, bank_name: null, payment_link: null });
  const n = (await c.query("select count(*)::int n from public.notifications where user_id = $1 and type = 'payout_review'", [s.admin])).rows[0].n;
  expect(n).toBe(1);
});

test("approve publishes, return keeps the last approved values", async () => {
  const s = await approvedSupplier(c);
  await submit(s.user, BANK);
  await expectError(q(s.user, "select public.admin_review_payout($1, 'approve', null)", [s.supplierId]), "ADMIN_ONLY");
  await q(s.admin, "select public.admin_review_payout($1, 'approve', null)", [s.supplierId]);
  let st = await settings(s.user);
  expect(st.approved.iban).toBe("SA0380000000608010167519");
  expect(st.review_status).toBe("none");
  expect(st.pending).toBeNull();
  await submit(s.user, { ...BANK, iban: "SA4420000001234567891234" });
  await expectError(q(s.admin, "select public.admin_review_payout($1, 'return', null)", [s.supplierId]), "NOTE_REQUIRED");
  await q(s.admin, "select public.admin_review_payout($1, 'return', 'الآيبان لا يطابق اسم المنشأة')", [s.supplierId]);
  st = await settings(s.user);
  expect(st.approved.iban).toBe("SA0380000000608010167519");
  expect(st.review_status).toBe("returned");
  expect(st.review_note).toBe("الآيبان لا يطابق اسم المنشأة");
  const kinds = (await c.query("select payload->>'decision' d from public.notifications where user_id = $1 and type = 'payout_reviewed' and channel = 'in_app' order by created_at", [s.user])).rows.map((r) => r.d);
  expect(kinds).toEqual(["approve", "return"]);
  await expectError(q(s.admin, "select public.admin_review_payout($1, 'approve', null)", [s.supplierId]), "NOT_FOUND");
});

test("usable options follow approval", async () => {
  const s = await approvedSupplier(c);
  await methods(s.user, { bank_transfer: true, payment_link: true, deposit: true, deposit_pct: 25 });
  expect(await options(s.supplierId)).toEqual({ methods: [], deposit_pct: 25 });
  await submit(s.user, { payment_link: LINK });
  await q(s.admin, "select public.admin_review_payout($1, 'approve', null)", [s.supplierId]);
  expect(await options(s.supplierId)).toEqual({ methods: ["payment_link", "deposit"], deposit_pct: 25 });
  await submit(s.user, { ...BANK, payment_link: LINK });
  await q(s.admin, "select public.admin_review_payout($1, 'approve', null)", [s.supplierId]);
  await methods(s.user, { bank_transfer: true, payment_link: true, cash_on_delivery: true, deposit: true, deposit_pct: 25 });
  expect((await options(s.supplierId)).methods).toEqual(["bank_transfer", "payment_link", "cash_on_delivery", "deposit"]);
});

test("another supplier and owners cannot read or change payment data", async () => {
  const a = await approvedSupplier(c);
  const b = await approvedSupplier(c);
  await methods(a.user, { cash_on_delivery: true });
  await submit(a.user, BANK);
  expect(await q(b.user, "select * from public.supplier_payment_settings where supplier_id = $1", [a.supplierId])).toHaveLength(0);
  expect(await q(b.user, "select * from public.supplier_payout_details where supplier_id = $1", [a.supplierId])).toHaveLength(0);
  const owner = await createUser(c, { role: "owner" });
  expect(await q(owner, "select * from public.supplier_payout_details")).toHaveLength(0);
  await expectError(q(owner, "select public.save_payment_methods($1)", [{ cash_on_delivery: true }]), "NOT_SUPPLIER");
  await expectError(q(owner, "select public.supplier_payment_options($1)", [a.supplierId]), "permission denied");
  await expectError(q(owner, "select public.admin_payout_queue()"), "ADMIN_ONLY");
  const queue = (await q(a.admin, "select r from public.admin_payout_queue() r")).map((x) => x.r);
  expect(queue.find((r) => r.supplier_id === a.supplierId)).toMatchObject({ trade_name: "مصنع الراحة", pending: { iban: "SA0380000000608010167519" } });
});
