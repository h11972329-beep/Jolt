import { beforeEach, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session.server", () => ({ requireRole: vi.fn(async () => ({ id: "admin" })) }));
const rpc = vi.fn(async () => ({ error: null as { message: string } | null }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ rpc }) }));
const updateUserById = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: () => ({ auth: { admin: { updateUserById } } }) }));

import { setUserStatus } from "@/app/admin/users/actions";

const ID = "11111111-1111-4111-8111-111111111111";
const form = (status: string) => { const f = new FormData(); f.set("id", ID); f.set("status", status); f.set("note", "مخالفة"); return f; };
const start = { ok: false, message: "", at: 0 };
beforeEach(() => { rpc.mockClear(); updateUserById.mockClear(); });

test("suspending also bans the account in Auth, so its session cannot be refreshed", async () => {
  expect((await setUserStatus(start, form("suspended"))).ok).toBe(true);
  expect(updateUserById).toHaveBeenCalledWith(ID, { ban_duration: "876000h" });
});

test("reactivating lifts the ban", async () => {
  await setUserStatus(start, form("active"));
  expect(updateUserById).toHaveBeenCalledWith(ID, { ban_duration: "none" });
});

test("a refused status change touches no ban", async () => {
  rpc.mockResolvedValueOnce({ error: { message: "PROTECTED_USER" } });
  expect((await setUserStatus(start, form("suspended"))).ok).toBe(false);
  expect(updateUserById).not.toHaveBeenCalled();
});
