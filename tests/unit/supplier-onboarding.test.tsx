import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const redirect = vi.fn((to: string) => { throw new Error(`REDIRECT ${to}`); });
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/auth/session.server", () => ({ requireRole: vi.fn(async () => ({ id: "u1", roles: ["supplier"] })) }));
type Res = { data: unknown; error: { message: string } | null };
const rpc = vi.fn<(fn: string, args?: unknown) => Promise<Res>>(async () => ({ data: null, error: null }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ rpc }) }));
const me = vi.hoisted(() => ({ value: null as null | { status: string } }));
vi.mock("@/lib/supplier/data.server", () => ({ loadMySupplier: async () => me.value }));

import { saveSupplierStep, submitStore } from "@/app/supplier/onboarding/actions";
import { AreasForm } from "@/components/supplier/areas-form";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
beforeEach(() => { rpc.mockClear(); redirect.mockClear(); me.value = { status: "draft" }; });

test("submitting without ticking the supplier terms is refused before the database", async () => {
  expect(await submitStore({ ok: false }, form({}))).toEqual({ ok: false, message: "وافق على شروط الموردين قبل الإرسال" });
  expect(rpc).not.toHaveBeenCalled();
});

test("submitting sends the current terms version", async () => {
  await expect(submitStore({ ok: false }, form({ agree: "on" }))).rejects.toThrow("REDIRECT /supplier?sent=1");
  expect(rpc).toHaveBeenCalledWith("submit_supplier", { p_agreement_version: "v1" });
});

test("a database refusal is shown in Arabic", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "INCOMPLETE" } });
  expect(await submitStore({ ok: false }, form({ agree: "on" }))).toEqual({ ok: false, message: "أكمل البيانات المطلوبة أولاً" });
});

test("areas are saved in halalas and the wizard moves to the terms", async () => {
  const f = form({ city_1: "on", delivery_1: "on", dfee_1: "150", dmin_1: "1", dmax_1: "3" });
  await expect(saveSupplierStep("areas", "wizard", { ok: false }, f)).rejects.toThrow("REDIRECT /supplier/onboarding/terms");
  expect(rpc).toHaveBeenCalledWith("set_supplier_areas", { p_rows: [{ city_id: 1, delivery_available: true, delivery_fee: 15000,
    installation_available: false, installation_fee: 0, lead_days_min: 1, lead_days_max: 3 }] });
});

test("a store under review cannot be edited", async () => {
  me.value = { status: "pending_review" };
  const r = await saveSupplierStep("terms", "settings", { ok: false }, form({}));
  expect(r.errors?.form).toBe("متجرك قيد المراجعة، ستتمكن من التعديل بعد رد فريق Jolt");
  expect(rpc).not.toHaveBeenCalled();
});

test("ticking a city opens its delivery, installation and lead-time fields", () => {
  render(<AreasForm action={vi.fn()} cities={[{ id: 1, name: "الرياض" }, { id: 2, name: "جدة" }]} initial={[]} />);
  expect(screen.queryByLabelText("رسوم التوصيل للطلب إلى جدة (ر.س)")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "جدة" }));
  expect(screen.getByLabelText("رسوم التوصيل للطلب إلى جدة (ر.س)")).toBeInTheDocument();
  expect(screen.getByLabelText("رسوم التركيب للقطعة في جدة (ر.س)")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "جدة" }));
  expect(screen.queryByLabelText("رسوم التوصيل للطلب إلى جدة (ر.س)")).toBeNull();
});
