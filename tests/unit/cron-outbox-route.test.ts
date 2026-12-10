import { afterEach, expect, test, vi } from "vitest";

const processOutbox = vi.fn(async () => ({ claimed: 0, sent: 0, skipped: 0, failed: 0 }));
vi.mock("@/lib/notifications/deliver.server", () => ({ processOutbox }));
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
  expect(await res.json()).toEqual({ claimed: 0, sent: 0, skipped: 0, failed: 0 });
  processOutbox.mockRejectedValueOnce(new Error("db down"));
  expect((await GET(req(`Bearer ${"s".repeat(20)}`))).status).toBe(503);
});
