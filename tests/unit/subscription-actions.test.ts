import { beforeEach, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const UID = "22222222-2222-4222-8222-222222222222";
vi.mock("@/lib/auth/session.server", () => ({ requireRole: vi.fn(async () => ({ id: UID })) }));
type Res = { data: unknown; error: { message: string } | null };
const rpc = vi.fn<(fn: string, args?: unknown) => Promise<Res>>(async () => ({ data: null, error: null }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ rpc }) }));
const upload = vi.fn<(path: string, file: File) => Promise<{ error: null }>>(async () => ({ error: null }));
const remove = vi.fn<(paths: string[]) => Promise<{ error: null }>>(async () => ({ error: null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: () => ({ storage: { from: () => ({ upload, remove }) } }) }));

import { startTransfer, uploadSubscriptionReceipt } from "@/app/owner/subscription/actions";

const PAY = "11111111-1111-4111-8111-111111111111";
const start = { ok: false };
const receiptForm = (type = "application/pdf") => {
  const f = new FormData();
  f.set("payment", PAY);
  f.set("receipt", new File(["x"], "r", { type }));
  return f;
};
beforeEach(() => { rpc.mockClear(); upload.mockClear(); remove.mockClear(); });

test("a receipt that is not an image or PDF is refused before upload", async () => {
  const r = await uploadSubscriptionReceipt(start, receiptForm("text/plain"));
  expect(r).toEqual({ ok: false, message: "الملف يجب أن يكون صورة أو PDF." });
  expect(upload).not.toHaveBeenCalled();
});

test("the receipt is stored in the owner's own folder, then reported", async () => {
  expect((await uploadSubscriptionReceipt(start, receiptForm())).ok).toBe(true);
  const path = upload.mock.calls[0][0] as string;
  expect(path).toMatch(new RegExp(`^sub/${UID}/[0-9a-f-]+\\.pdf$`));
  expect(rpc).toHaveBeenCalledWith("submit_subscription_receipt", { p_payment: PAY, p_path: path });
});

test("a refused receipt is removed again", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "NOT_ACCEPTING_RECEIPTS" } });
  expect((await uploadSubscriptionReceipt(start, receiptForm())).ok).toBe(false);
  expect(remove).toHaveBeenCalled();
});

test("choosing a plan while a receipt is in review says so", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "IN_REVIEW" } });
  const f = new FormData();
  f.set("plan", "premium");
  expect(await startTransfer(start, f)).toEqual({ ok: false, message: "لديك إيصال قيد المراجعة" });
  const bad = new FormData();
  bad.set("plan", "gold");
  expect((await startTransfer(start, bad)).ok).toBe(false);
});
