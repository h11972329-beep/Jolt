import pg from "pg";
import { randomUUID } from "node:crypto";

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/jolt_test";

export async function db(): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

export async function createUser(
  c: pg.Client,
  opts: { role: "owner" | "provider" | "supplier"; email?: string; meta?: Record<string, unknown> },
): Promise<string> {
  const id = randomUUID();
  const meta = { full_name: "مستخدم تجريبي", role: opts.role, ...opts.meta };
  await c.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [
    id,
    opts.email ?? `${id}@test.local`,
    meta,
  ]);
  return id;
}

export async function makeAdmin(c: pg.Client, userId: string): Promise<void> {
  await c.query(
    "insert into public.user_roles (user_id, role_id) select $1, id from public.roles where key = 'super_admin' on conflict do nothing",
    [userId],
  );
}

/** Run fn as an authenticated user (or anon when userId is null) inside a transaction with RLS active. */
export async function as<T>(c: pg.Client, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await c.query("begin");
  try {
    await c.query(`set local role ${userId ? "authenticated" : "anon"}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(userId ? { sub: userId, role: "authenticated" } : { role: "anon" }),
    ]);
    const result = await fn();
    await c.query("commit");
    return result;
  } catch (e) {
    await c.query("rollback");
    throw e;
  }
}

/** Run fn as service_role (server-side code path, bypasses RLS). */
export async function asService<T>(c: pg.Client, fn: () => Promise<T>): Promise<T> {
  await c.query("begin");
  try {
    await c.query("set local role service_role");
    const result = await fn();
    await c.query("commit");
    return result;
  } catch (e) {
    await c.query("rollback");
    throw e;
  }
}

/** Assert the promise is rejected by a permission/RLS check. */
export async function expectDenied(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === "42501" || /row-level security|permission denied/i.test(err.message ?? "")) return;
    throw new Error(`Expected permission denial, got: ${err.code} ${err.message}`);
  }
  throw new Error("Expected permission denial, but the query succeeded");
}

/** Assert the promise is rejected with the given SQLSTATE or message fragment. */
export async function expectError(p: Promise<unknown>, codeOrMessage: string): Promise<void> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === codeOrMessage || (err.message ?? "").includes(codeOrMessage)) return;
    throw new Error(`Expected ${codeOrMessage}, got: ${err.code} ${err.message}`);
  }
  throw new Error(`Expected ${codeOrMessage}, but the query succeeded`);
}
