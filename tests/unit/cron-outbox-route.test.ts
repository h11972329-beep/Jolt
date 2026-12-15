import { afterEach, expect, test, vi } from "vitest";

const processOutbox = vi.fn(async () => ({ claimed: 0, sent: 0, skipped: 0, failed: 0 }));
vi.mock("@/lib/notifications/deliver.server", () => ({ processOutbox }));
const calls: string[] = [];
const rpc = vi.fn(async (name: string) => {
  calls.push(name);
  return { data: 2, error: null };
});
processOutbox.mockImplementation(async () => {
  calls.push("outbox");
  return { claimed: 0, sent: 0, skipped: 0, failed: 0 };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: () => ({ rpc }) }));
const { GET } = await import("@/app/api/cron/outbox/route");
const req = (auth?: string) => new Request("http://x/api/cron/outbox", { headers: auth ? { authorization: auth } : {} }) as never;

afterEach(() => vi.unstubAllEnvs());

test("the outbox cron refuses callers without the secret", async () => {
  vi.stubEnv("CRON_SECRET", "s".repeat(20));
  expect((await GET(req())).status).toBe(401);
  expect((await GET(req("Bearer wrong"))).status).toBe(401);
  expect(processOutbox).not.toHaveBeenCalled();
});

test("the outbox cron runs the sender for the scheduler and reports counts", async () => {
  vi.stubEnv("CRON_SECRET", "s".repeat(20));
  const res = await GET(req(`Bearer ${"s".repeat(20)}`));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ claimed: 0, sent: 0, skipped: 0, failed: 0, swept: 2, orders: null, negotiations: null });
  processOutbox.mockRejectedValueOnce(new Error("db down"));
  expect((await GET(req(`Bearer ${"s".repeat(20)}`))).status).toBe(503);
});

test("the outbox cron sweeps subscriptions first, and a failed sweep does not stop sending", async () => {
  vi.stubEnv("CRON_SECRET", "s".repeat(20));
  calls.length = 0;
  await GET(req(`Bearer ${"s".repeat(20)}`));
  expect(calls).toEqual(["sweep_subscriptions", "run_order_timeouts", "run_negotiation_timeouts", "outbox"]);
  rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } } as never);
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  const res = await GET(req(`Bearer ${"s".repeat(20)}`));
  expect(res.status).toBe(200);
  expect((await res.json()).swept).toBeNull();
  expect(err).toHaveBeenCalled();
  err.mockRestore();
});

test("the cron also runs the order timeouts, and a failure there does not stop sending", async () => {
  vi.stubEnv("CRON_SECRET", "s".repeat(20));
  rpc.mockResolvedValueOnce({ data: 0, error: null } as never).mockResolvedValueOnce({ data: { cancelled: 1, completed: 2 }, error: null } as never);
  expect((await (await GET(req(`Bearer ${"s".repeat(20)}`))).json()).orders).toEqual({ cancelled: 1, completed: 2 });
  rpc.mockResolvedValueOnce({ data: 0, error: null } as never).mockResolvedValueOnce({ data: null, error: { message: "boom" } } as never);
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  const res = await GET(req(`Bearer ${"s".repeat(20)}`));
  expect(res.status).toBe(200);
  expect((await res.json()).orders).toBeNull();
  err.mockRestore();
});

test("the cron also runs the negotiation timeouts, and a failure there does not stop sending", async () => {
  vi.stubEnv("CRON_SECRET", "s".repeat(20));
  rpc.mockResolvedValueOnce({ data: 0, error: null } as never).mockResolvedValueOnce({ data: null, error: null } as never)
    .mockResolvedValueOnce({ data: { expired: 1, quotes_expired: 0 }, error: null } as never);
  expect((await (await GET(req(`Bearer ${"s".repeat(20)}`))).json()).negotiations).toEqual({ expired: 1, quotes_expired: 0 });
  rpc.mockResolvedValueOnce({ data: 0, error: null } as never).mockResolvedValueOnce({ data: null, error: null } as never)
    .mockResolvedValueOnce({ data: null, error: { message: "boom" } } as never);
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  const res = await GET(req(`Bearer ${"s".repeat(20)}`));
  expect(res.status).toBe(200);
  expect((await res.json()).negotiations).toBeNull();
  err.mockRestore();
});
