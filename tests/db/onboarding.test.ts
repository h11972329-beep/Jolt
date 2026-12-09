import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { as, createUser, db, expectDenied, expectError } from "./helpers";
import { completeProperty, createProperty } from "./fixtures";

let c: pg.Client;
beforeAll(async () => {
  c = await db();
});
afterAll(async () => c?.end());

const submit = (owner: string, id: string) =>
  as(c, owner, () =>
    c.query(
      "update public.properties set status = 'pending_review' where id = $1",
      [id],
    ),
  );

test("owner picks an owner plan; provider-audience or inactive plan is refused", async () => {
  const owner = await createUser(c, { role: "owner" });
  const r = await as(c, owner, () =>
    c.query(
      "update public.users set selected_plan_id = (select id from public.plans where key = 'premium') where id = $1",
      [owner],
    ),
  );
  expect(r.rowCount).toBe(1);
  await c.query(
    "insert into public.plans (key, name, price_monthly, audience) values ('prov-x', 'مورد', 0, 'provider') on conflict do nothing",
  );
  await c.query(
    "insert into public.plans (key, name, price_monthly, active) values ('old-x', 'قديمة', 0, false) on conflict do nothing",
  );
  try {
    for (const key of ["prov-x", "old-x"]) {
      const plan = (
        await c.query("select id from public.plans where key = $1", [key])
      ).rows[0].id;
      await expectError(
        as(c, owner, () =>
          c.query(
            "update public.users set selected_plan_id = $2 where id = $1",
            [owner, plan],
          ),
        ),
        "INVALID_PLAN",
      );
    }
  } finally {
    await c.query("delete from public.plans where key in ('prov-x', 'old-x')");
  }
});

test("submit refused with INCOMPLETE_PHOTOS when only 2 images", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner, { images: 2 });
  await expectError(submit(owner, id), "INCOMPLETE_PHOTOS");
});

test("submit refused with INCOMPLETE_PHOTOS when no cover", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await c.query(
    "update public.property_images set is_cover = false where property_id = $1",
    [id],
  );
  await expectError(submit(owner, id), "INCOMPLETE_PHOTOS");
});

test("submit refused with INCOMPLETE_PRICING for period unit without periods", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await c.query(
    "update public.properties set booking_unit = 'period' where id = $1",
    [id],
  );
  await expectError(submit(owner, id), "INCOMPLETE_PRICING");
});

test("submit refused with INCOMPLETE_POLICIES without license_number", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await c.query(
    "update public.properties set license_number = null where id = $1",
    [id],
  );
  await expectError(submit(owner, id), "INCOMPLETE_POLICIES");
});

test("submit refused with INCOMPLETE_DETAILS / FACILITIES / PLAN", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  await c.query(
    "update public.properties set description = '  ' where id = $1",
    [id],
  );
  await expectError(submit(owner, id), "INCOMPLETE_DETAILS");
  await c.query(
    "update public.properties set description = 'وصف', max_guests = null where id = $1",
    [id],
  );
  await expectError(submit(owner, id), "INCOMPLETE_FACILITIES");
  await c.query("update public.properties set max_guests = 10 where id = $1", [
    id,
  ]);
  await c.query(
    "update public.users set selected_plan_id = null where id = $1",
    [owner],
  );
  await expectError(submit(owner, id), "INCOMPLETE_PLAN");
});

test("complete property moves draft → pending_review; owner still cannot set active", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, owner);
  const r = await submit(owner, id);
  expect(r.rowCount).toBe(1);
  await expectDenied(
    as(c, owner, () =>
      c.query("update public.properties set status = 'active' where id = $1", [
        id,
      ]),
    ),
  );
});

test("set_property_cover leaves exactly one cover; another owner changes nothing", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, a);
  const imgs = (
    await c.query(
      "select id from public.property_images where property_id = $1 order by sort_order",
      [id],
    )
  ).rows;
  await as(c, a, () =>
    c.query("select public.set_property_cover($1)", [imgs[2].id]),
  );
  await as(c, a, () =>
    c.query("select public.set_property_cover($1)", [imgs[1].id]),
  );
  const covers = (
    await c.query(
      "select id from public.property_images where property_id = $1 and is_cover",
      [id],
    )
  ).rows;
  expect(covers.map((x) => x.id)).toEqual([imgs[1].id]);
  await as(c, b, () =>
    c.query("select public.set_property_cover($1)", [imgs[0].id]),
  );
  const after = (
    await c.query(
      "select id from public.property_images where property_id = $1 and is_cover",
      [id],
    )
  ).rows;
  expect(after.map((x) => x.id)).toEqual([imgs[1].id]);
});

test("owner B cannot read or update owner A's draft, images or pricing", async () => {
  const a = await createUser(c, { role: "owner" });
  const b = await createUser(c, { role: "owner" });
  const id = await completeProperty(c, a);
  const read = await as(c, b, () =>
    c.query(
      `select (select count(*) from public.properties where id = $1)::int p,
            (select count(*) from public.property_images where property_id = $1)::int i,
            (select count(*) from public.pricing_rules where property_id = $1)::int r`,
      [id],
    ),
  );
  expect(read.rows[0]).toEqual({ p: 0, i: 0, r: 0 });
  const upd = await as(c, b, () =>
    c.query("update public.properties set name = 'x' where id = $1", [id]),
  );
  expect(upd.rowCount).toBe(0);
  const pr = await as(c, b, () =>
    c.query(
      "update public.pricing_rules set price = 1 where property_id = $1",
      [id],
    ),
  );
  expect(pr.rowCount).toBe(0);
  const draft = await createProperty(c, a);
  expect(
    (
      await as(c, b, () =>
        c.query("select 1 from public.properties where id = $1", [draft]),
      )
    ).rowCount,
  ).toBe(0);
});

test("three platform cancellation policies are readable by anon", async () => {
  const r = await as(c, null, () =>
    c.query(
      "select name from public.cancellation_policies where owner_id is null order by name",
    ),
  );
  expect(r.rows.map((x) => x.name).sort()).toEqual(
    ["صارمة", "متوسطة", "مرنة"].sort(),
  );
});

test("owner cannot insert a property straight into pending_review", async () => {
  const owner = await createUser(c, { role: "owner" });
  const city = (await c.query("select id from public.cities limit 1")).rows[0].id;
  await expectError(
    as(c, owner, () =>
      c.query(
        "insert into public.properties (owner_id, slug, name, city_id, status) values ($1, $2, 'x', $3, 'pending_review')",
        [owner, `bypass-${Date.now()}`, city],
      ),
    ),
    "INCOMPLETE_PHOTOS",
  );
});

test("the same image path cannot be registered twice for a property", async () => {
  const owner = await createUser(c, { role: "owner" });
  const id = await createProperty(c, owner);
  const path = `${id}/00000000-0000-4000-8000-000000000001.webp`;
  await as(c, owner, () => c.query("insert into public.property_images (property_id, path, sort_order) values ($1, $2, 0)", [id, path]));
  await expectError(
    as(c, owner, () => c.query("insert into public.property_images (property_id, path, sort_order) values ($1, $2, 1)", [id, path])),
    "23505",
  );
});
