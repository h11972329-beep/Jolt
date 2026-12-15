import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError, makeAdmin } from "./helpers";
import { activeTrial, payableSupplier, placeOrder, publishedProduct } from "./fixtures";

let c: pg.Client;
let admin: string;
beforeAll(async () => { c = await db(); admin = await createUser(c, { role: "owner" }); await makeAdmin(c, admin); });
afterAll(async () => c?.end());

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const call = (user: string, fn: string, ...args: unknown[]) =>
  q(user, `select public.${fn}(${args.map((_, n) => `$${n + 1}`).join(", ")}) r`, args).then((r) => r[0].r);
const trialOwner = async () => { const o = await createUser(c, { role: "owner" }); await activeTrial(c, o); return o; };
async function anOrder() {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const { id } = await placeOrder(c, owner, product, s.cityId);
  return { s, product, owner, order: id };
}
const notes = async (user: string, type: string) =>
  Number((await c.query("select count(*) n from public.notifications where user_id = $1 and type = $2", [user, type])).rows[0].n);
const complete = (order: string) => c.query("update public.supplier_orders set status = 'completed' where id = $1", [order]);

test("either party opens one complaint per side; strangers cannot; admins and the other party are told", async () => {
  const { s, owner, order } = await anOrder();
  const id = await call(owner, "open_complaint", order, "not_delivered", "لم يصل الطلب حتى الآن رغم مرور الموعد");
  expect((await call(owner, "complaint_view", id))).toMatchObject({ status: "open", side: "owner", kind: "not_delivered", role: "owner" });
  expect((await call(owner, "complaint_view", id)).reference).toMatch(/^JC\d{7}$/);
  await expectError(call(owner, "open_complaint", order, "other", "شكوى ثانية على نفس الطلب"), "COMPLAINT_OPEN");
  const sid = await call(s.user, "open_complaint", order, "payment", "لم يصل المبلغ بعد رغم إرسال الإيصال");
  expect(sid).toBeTruthy();
  await expectError(call(await trialOwner(), "open_complaint", order, "other", "لست طرفاً في هذا الطلب"), "NOT_FOUND");
  await expectError(call(owner, "open_complaint", order, "other", "قصير"), "COMPLAINT_TEXT_INVALID");
  await expectError(call(owner, "open_complaint", order, "weird", "نوع غير معروف للشكوى"), "KIND_INVALID");
  expect(await notes(admin, "complaint_new")).toBeGreaterThan(0);
  expect(await notes(s.user, "complaint_new")).toBeGreaterThan(0);
});

test("the admin reviews and decides with a note; messages stop when it is closed", async () => {
  const { s, owner, order } = await anOrder();
  const id = await call(owner, "open_complaint", order, "damaged", "وصلت قطعة مكسورة من الجلسة");
  await call(s.user, "complaint_message", id, "سنرسل قطعة بديلة");
  await expectError(call(owner, "admin_complaint_status", id, "resolved", "تم"), "ADMIN_ONLY");
  await call(admin, "admin_complaint_status", id, "in_review", null);
  await expectError(call(admin, "admin_complaint_status", id, "resolved", ""), "NOTE_REQUIRED");
  await call(admin, "admin_complaint_status", id, "resolved", "اتفق الطرفان على استبدال القطعة خلال أسبوع");
  const v = await call(owner, "complaint_view", id);
  expect(v).toMatchObject({ status: "resolved", decision_note: "اتفق الطرفان على استبدال القطعة خلال أسبوع" });
  expect(v.messages.map((m: { side: string }) => m.side)).toEqual(["owner", "supplier", "admin"]);
  await expectError(call(owner, "complaint_message", id, "ما زلت أنتظر"), "BAD_STATE");
  expect(await notes(owner, "complaint_update")).toBeGreaterThan(0);
  expect(await notes(s.user, "complaint_update")).toBeGreaterThan(0);
  // A closed complaint frees the side to open a new one.
  expect(await call(owner, "open_complaint", order, "other", "مشكلة جديدة بعد الاستبدال")).toBeTruthy();
  expect((await q(owner, "select public.order_complaints_for($1) r", [order])).length).toBe(2);
  await expectError(call(await trialOwner(), "complaint_view", id), "NOT_FOUND");
  expect((await call(admin, "complaint_view", id)).role).toBe("admin");
});

test("reviews: once per completed order by its owner; the average shows from three visible reviews", async () => {
  const { s, product, owner, order } = await anOrder();
  await expectError(call(owner, "review_order", order, 5, null), "BAD_STATE");
  await complete(order);
  await expectError(call(await trialOwner(), "review_order", order, 5, null), "NOT_FOUND");
  await expectError(call(owner, "review_order", order, 6, null), "STARS_INVALID");
  const r1 = await call(owner, "review_order", order, 5, "ممتاز");
  await expectError(call(owner, "review_order", order, 4, null), "ALREADY_REVIEWED");
  await call(s.user, "reply_review", r1, "شكراً لك");
  await expectError(call(s.user, "reply_review", r1, "مرة ثانية"), "ALREADY_REPLIED");
  expect(await call(owner, "supplier_rating", s.supplierId)).toMatchObject({ count: 1, avg: null });
  const ids = [r1];
  for (const stars of [3, 4]) {
    const o2 = await trialOwner();
    const { id } = await placeOrder(c, o2, product, s.cityId);
    await complete(id);
    ids.push(await call(o2, "review_order", id, stars, null));
  }
  expect(await call(owner, "supplier_rating", s.supplierId)).toMatchObject({ count: 3, avg: 4 });
  await expectError(call(s.user, "admin_hide_review", ids[1], true, "إساءة"), "ADMIN_ONLY");
  await call(admin, "admin_hide_review", ids[1], true, "تقييم غير مرتبط بالطلب");
  expect(await call(owner, "supplier_rating", s.supplierId)).toMatchObject({ count: 2, avg: null });
  const list = await q(s.user, "select public.supplier_reviews_for($1) r", [s.supplierId]);
  expect(list.length).toBe(2);
});

test("misleading-offer reports: once per product, the supplier never sees the reporter", async () => {
  const s = await payableSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const id = await call(owner, "report_offer", product, "الخصم المعلن غير موجود عند الطلب");
  await expectError(call(owner, "report_offer", product, "مرة ثانية على نفس المنتج"), "ALREADY_REPORTED");
  await expectError(call(await trialOwner(), "report_offer", product, "قصير"), "REPORT_TEXT_INVALID");
  expect(await q(s.user, "select * from public.offer_reports")).toEqual([]);
  await expectError(call(s.user, "admin_reports", "open"), "ADMIN_ONLY");
  const rows = (await q(admin, "select public.admin_reports('open') r")).map((r) => r.r);
  expect(rows.some((r: { id: string }) => r.id === id)).toBe(true);
  await call(admin, "admin_resolve_report", id, "dismissed", "الخصم صحيح ومطابق");
  expect((await q(admin, "select public.admin_reports('open') r")).some((r) => r.r.id === id)).toBe(false);
});

test("anon executes none of the new functions; internal helpers are closed to signed-in users", async () => {
  const { rows } = await c.query(`select p.proname, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any($1)`,
    [["open_complaint", "complaint_message", "admin_complaint_status", "complaint_view", "my_complaints", "order_complaints_for",
      "admin_complaints", "review_order", "reply_review", "admin_hide_review", "supplier_rating", "supplier_reviews_for", "report_offer",
      "admin_resolve_report", "admin_reports", "complaint_party", "complaint_notify"]]);
  expect(rows.length).toBe(17);
  for (const r of rows) expect(r.a).toBe(false);
  for (const r of rows.filter((x) => ["complaint_party", "complaint_notify"].includes(x.proname))) expect(r.u).toBe(false);
  await expectDenied(q(null, "select * from public.order_complaints"));
});
