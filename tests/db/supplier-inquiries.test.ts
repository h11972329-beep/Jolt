import type pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectError } from "./helpers";
import { activeTrial, approvedSupplier, expireSubscription, publishedProduct } from "./fixtures";

let c: pg.Client;
beforeAll(async () => { c = await db(); });
afterAll(async () => c?.end());

const q = (user: string | null, sql: string, args: unknown[] = []) => as(c, user, async () => (await c.query(sql, args)).rows);
const trialOwner = async () => { const o = await createUser(c, { role: "owner" }); await activeTrial(c, o); return o; };

/** A published product, a trial owner, and the owner's first message. */
async function started() {
  const s = await approvedSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const [{ id }] = await q(owner, "select public.start_inquiry($1, $2, 'هل يتوفر باللون الرمادي؟', '{}', $3) id",
    [product, s.cityId, randomUUID()]);
  return { s, product, owner, id: id as string };
}
const send = (user: string, id: string, body: string, files: string[] = []) =>
  q(user, "select public.send_inquiry_message($1, $2, $3) id", [id, body, files]);
/** A file as the browser's signed upload leaves it in the bucket. */
const stored = async (path: string) => {
  await c.query("insert into storage.objects (bucket_id, name) values ('inquiry-files', $1)", [path]);
  return path;
};
const notes = async (user: string, type: string) =>
  (await c.query("select channel from public.notifications where user_id = $1 and type = $2 order by channel", [user, type])).rows.map((r) => r.channel);

test("an owner starts a conversation, the supplier is notified and replies, the owner is notified", async () => {
  const { s, owner, id } = await started();
  expect(await notes(s.user, "inquiry_new")).toEqual(["email", "in_app"]);
  await send(s.user, id, "نعم متوفر، التوصيل خلال 3 أيام.");
  expect(await notes(owner, "inquiry_message")).toEqual(["email", "in_app"]);
  const [row] = await q(owner, "select status, last_sender from public.supplier_inquiries where id = $1", [id]);
  expect(row).toEqual({ status: "open", last_sender: "supplier" });
  expect((await q(s.user, "select count(*)::int n from public.inquiry_messages where inquiry_id = $1", [id]))[0].n).toBe(2);
});

test("asking again continues the same conversation and reopens it", async () => {
  const { s, product, owner, id } = await started();
  await q(s.user, "select public.close_inquiry($1)", [id]);
  expect((await q(owner, "select public.inquiry_for_product($1) id", [product]))[0].id).toBe(id);
  const [{ id: again }] = await q(owner, "select public.start_inquiry($1, $2, 'سؤال آخر', '{}', $3) id", [product, s.cityId, randomUUID()]);
  expect(again).toBe(id);
  const [row] = await q(owner, "select status, (select count(*)::int from public.inquiry_messages m where m.inquiry_id = i.id) n from public.supplier_inquiries i where id = $1", [id]);
  expect(row).toEqual({ status: "open", n: 2 });
});

test("another owner and another supplier cannot read or write the conversation", async () => {
  const { id } = await started();
  const otherOwner = await trialOwner();
  const other = await approvedSupplier(c);
  for (const u of [otherOwner, other.user]) {
    expect(await q(u, "select * from public.supplier_inquiries where id = $1", [id])).toHaveLength(0);
    expect(await q(u, "select * from public.inquiry_messages where inquiry_id = $1", [id])).toHaveLength(0);
    await expectError(send(u, id, "مرحبا"), "NOT_FOUND");
    await expectError(q(u, "select public.close_inquiry($1)", [id]), "NOT_FOUND");
  }
});

test("sending is refused when the product is hidden or the supplier suspended, reading still works", async () => {
  const a = await started();
  await q(a.s.user, "select public.set_product_visibility($1, true)", [a.product]);
  await expectError(send(a.owner, a.id, "هل عاد؟"), "INQUIRY_LOCKED");
  await expectError(send(a.s.user, a.id, "سيعود قريباً"), "INQUIRY_LOCKED");
  expect(await q(a.owner, "select * from public.inquiry_messages where inquiry_id = $1", [a.id])).toHaveLength(1);
  const b = await started();
  await q(b.s.admin, "select public.admin_review_supplier($1, 'suspend', 'مخالفة')", [b.s.supplierId]);
  await expectError(send(b.owner, b.id, "مرحبا"), "INQUIRY_LOCKED");
  await expectError(q(b.owner, "select public.start_inquiry($1, $2, 'مرحبا', '{}', $3)", [b.product, b.s.cityId, randomUUID()]), "NOT_FOUND");
});

test("an owner without access cannot start or send but can still read", async () => {
  const { s, product, owner, id } = await started();
  await expireSubscription(c, owner);
  await expectError(send(owner, id, "مرحبا"), "NO_ACCESS");
  await expectError(q(owner, "select public.start_inquiry($1, $2, 'مرحبا', '{}', $3)", [product, s.cityId, randomUUID()]), "NO_ACCESS");
  expect(await q(owner, "select * from public.inquiry_messages where inquiry_id = $1", [id])).toHaveLength(1);
});

test("an owner cannot ask about a product in a city the supplier does not serve", async () => {
  const s = await approvedSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const other = (await c.query("select id from public.cities where id <> $1 order by id limit 1", [s.cityId])).rows[0].id;
  await expectError(q(owner, "select public.start_inquiry($1, $2, 'مرحبا', '{}', $3)", [product, other, randomUUID()]), "CITY_NOT_SERVED");
});

test("message rules: empty, too long, too many files, foreign or traversal paths", async () => {
  const { owner, id } = await started();
  const file = (ext = "pdf") => `${id}/${randomUUID()}.${ext}`;
  await expectError(send(owner, id, "   "), "MESSAGE_EMPTY");
  await expectError(send(owner, id, "ا".repeat(2001)), "MESSAGE_TOO_LONG");
  await expectError(send(owner, id, "ملفات", Array.from({ length: 6 }, () => file())), "TOO_MANY_FILES");
  await expectError(send(owner, id, "ملف", [`${randomUUID()}/${randomUUID()}.pdf`]), "FILE_INVALID");
  await expectError(send(owner, id, "ملف", [`${id}/../${randomUUID()}.pdf`]), "FILE_INVALID");
  await expectError(send(owner, id, "ملف", [file("exe")]), "FILE_INVALID");
  await expectError(send(owner, id, "ملف", [file()]), "FILE_MISSING");
  await send(owner, id, "", [await stored(file("jpg")), await stored(file("png"))]);
  const rows = await q(owner, "select attachments from public.inquiry_messages where inquiry_id = $1 and body = ''", [id]);
  expect(rows[0].attachments).toHaveLength(2);
});

test("thirty-one messages in an hour are rate limited", async () => {
  const { owner, id } = await started();
  for (let i = 0; i < 29; i++) await send(owner, id, `رسالة ${i}`);
  await expectError(send(owner, id, "رسالة زائدة"), "RATE_LIMITED");
});

test("counts and read marks", async () => {
  const { s, id } = await started();
  expect((await q(s.user, "select public.supplier_inquiry_counts() c"))[0].c).toEqual({ open: 1, waiting: 1 });
  await send(s.user, id, "أهلاً بك");
  expect((await q(s.user, "select public.supplier_inquiry_counts() c"))[0].c).toEqual({ open: 1, waiting: 0 });
  await c.query("update public.supplier_inquiries set supplier_read_at = null where id = $1", [id]);
  await q(s.user, "select public.mark_inquiry_read($1)", [id]);
  expect((await c.query("select supplier_read_at from public.supplier_inquiries where id = $1", [id])).rows[0].supplier_read_at).not.toBeNull();
});

test("the supplier sees the owner's name and city but no contact", async () => {
  const { s, id } = await started();
  const [row] = await q(s.user, "select * from public.supplier_inquiries where id = $1", [id]);
  expect(Object.keys(row).join(",")).not.toMatch(/phone|email/);
  const [{ v }] = await q(s.user, "select public.inquiry_view($1) v", [id]);
  expect(v.owner_name).toBe("مستخدم تجريبي");
  expect(v.city).toBe("الرياض");
  expect(JSON.stringify(v)).not.toMatch(/phone|email|@test\.local/);
});

test("inquiry_state reports locked after the product is hidden", async () => {
  const { s, product, owner, id } = await started();
  expect((await q(owner, "select public.inquiry_state($1) v", [id]))[0].v).toEqual({ locked: false, status: "open" });
  await q(s.user, "select public.set_product_visibility($1, true)", [product]);
  expect((await q(owner, "select public.inquiry_state($1) v", [id]))[0].v.locked).toBe(true);
});

test("inquiry_participant and can_read_inquiry_object", async () => {
  const { s, owner, id } = await started();
  const stranger = await trialOwner();
  const one = async (u: string, sql: string, args: unknown[]) => (await q(u, sql, args))[0].v;
  expect(await one(owner, "select public.inquiry_participant($1) v", [id])).toBe("owner");
  expect(await one(s.user, "select public.inquiry_participant($1) v", [id])).toBe("supplier");
  expect(await one(s.admin, "select public.inquiry_participant($1) v", [id])).toBe("admin");
  expect(await one(stranger, "select public.inquiry_participant($1) v", [id])).toBeNull();
  const path = `${id}/${randomUUID()}.pdf`;
  expect(await one(owner, "select public.can_read_inquiry_object($1) v", [path])).toBe(true);
  expect(await one(stranger, "select public.can_read_inquiry_object($1) v", [path])).toBe(false);
});

test("my_inquiries lists each side's conversations with names, filtered", async () => {
  const { s, owner, id } = await started();
  const mine = (u: string, f: string) => q(u, "select r from public.my_inquiries($1) r", [f]).then((rows) => rows.map((x) => x.r));
  const [o] = await mine(owner, "all");
  expect(o).toMatchObject({ id, product_name: "جلسة خارجية 5 مقاعد", supplier_name: "مصنع الراحة", status: "open", unread: false });
  const waiting = await mine(s.user, "waiting");
  expect(waiting.map((r) => r.id)).toContain(id);
  expect(waiting.find((r) => r.id === id)).toMatchObject({ owner_name: "مستخدم تجريبي", unread: true });
  expect((await mine(s.user, "closed")).map((r) => r.id)).not.toContain(id);
  expect(await mine(await trialOwner(), "all")).toHaveLength(0);
});

test("a product with inquiries cannot be deleted, only hidden", async () => {
  const { s, product } = await started();
  await expectError(q(s.user, "select public.delete_product($1)", [product]), "HAS_INQUIRIES");
  await q(s.user, "select public.set_product_visibility($1, true)", [product]);
});

test("check_start_inquiry runs the start checks before any upload and gives the existing conversation", async () => {
  const s = await approvedSupplier(c);
  const product = await publishedProduct(c, s);
  const owner = await trialOwner();
  const check = (u: string, city: number) => q(u, "select public.check_start_inquiry($1, $2) id", [product, city]);
  expect((await check(owner, s.cityId))[0].id).toBeNull();
  const [{ id }] = await q(owner, "select public.start_inquiry($1, $2, 'مرحبا', '{}', $3) id", [product, s.cityId, randomUUID()]);
  expect((await check(owner, s.cityId))[0].id).toBe(id);
  const other = (await c.query("select id from public.cities where id <> $1 and active order by id limit 1", [s.cityId])).rows[0].id;
  await expectError(check(owner, other), "CITY_NOT_SERVED");
  await expectError(check(s.admin, s.cityId), "NO_ACCESS");
  const lapsed = await trialOwner();
  await expireSubscription(c, lapsed);
  await expectError(check(lapsed, s.cityId), "NO_ACCESS");
  await q(s.user, "select public.set_product_visibility($1, true)", [product]);
  await expectError(check(owner, s.cityId), "NOT_FOUND");
});

test("check_send_inquiry runs the send checks before any upload", async () => {
  const { s, product, owner, id } = await started();
  const check = (u: string) => q(u, "select public.check_send_inquiry($1) r", [id]);
  expect((await check(owner))[0].r).toBe("owner");
  expect((await check(s.user))[0].r).toBe("supplier");
  await expectError(check(s.admin), "NOT_FOUND");
  await expectError(check(await trialOwner()), "NOT_FOUND");
  await expireSubscription(c, owner);
  await expectError(check(owner), "NO_ACCESS");
  await q(s.user, "select public.set_product_visibility($1, true)", [product]);
  await expectError(check(s.user), "INQUIRY_LOCKED");
});
