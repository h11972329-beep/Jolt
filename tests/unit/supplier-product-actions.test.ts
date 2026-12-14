import { beforeEach, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const redirect = vi.fn((to: string) => { throw new Error(`REDIRECT ${to}`); });
vi.mock("next/navigation", () => ({ redirect: (to: string) => redirect(to) }));
vi.mock("@/lib/auth/session.server", () => ({ requireRole: vi.fn(async () => ({ id: "u1", roles: ["supplier"] })) }));
type Res = { data: unknown; error: { message: string; details?: string } | null };
const rpc = vi.fn<(fn: string, args?: unknown) => Promise<Res>>(async () => ({ data: null, error: null }));
const remove = vi.fn<(paths: string[]) => Promise<{ error: null }>>(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ rpc, storage: { from: () => ({ remove }) } }) }));
const SUP = "11111111-1111-4111-8111-111111111111";
const PID = "22222222-2222-4222-8222-222222222222";
const product = vi.hoisted(() => ({ value: null as null | { id: string; supplierId: string; basePrice: number | null; images: { path: string }[] } }));
vi.mock("@/lib/supplier/products.server", () => ({ loadMyProduct: async () => product.value }));

import { addProductPhoto, deleteProduct, publishProduct, removeProductPhoto } from "@/app/supplier/products/actions";

beforeEach(() => {
  rpc.mockClear(); remove.mockClear(); redirect.mockClear();
  product.value = { id: PID, supplierId: SUP, basePrice: 500000, images: [{ path: `${SUP}/${PID}/a.webp` }] };
});

test("a photo outside the supplier's product folder is refused", async () => {
  expect(await addProductPhoto(PID, `other/${PID}/x.webp`)).toEqual({ ok: false, errors: { form: "مسار الصورة غير صالح" } });
  expect(rpc).not.toHaveBeenCalled();
});

test("a new photo is appended after the existing ones", async () => {
  expect((await addProductPhoto(PID, `${SUP}/${PID}/b.webp`)).ok).toBe(true);
  expect(rpc).toHaveBeenCalledWith("set_product_images", { p_product: PID, p_paths: [`${SUP}/${PID}/a.webp`, `${SUP}/${PID}/b.webp`] });
});

test("removing a photo deletes its file", async () => {
  expect((await removeProductPhoto(PID, `${SUP}/${PID}/a.webp`)).ok).toBe(true);
  expect(rpc).toHaveBeenCalledWith("set_product_images", { p_product: PID, p_paths: [] });
  expect(remove).toHaveBeenCalledWith([`${SUP}/${PID}/a.webp`]);
});

test("deleting a product removes the storage paths the database returns", async () => {
  rpc.mockResolvedValueOnce({ data: [`${SUP}/${PID}/a.webp`], error: null });
  await expect(deleteProduct(PID)).rejects.toThrow("REDIRECT /supplier/products?deleted=1");
  expect(rpc).toHaveBeenCalledWith("delete_product", { p_product: PID });
  expect(remove).toHaveBeenCalledWith([`${SUP}/${PID}/a.webp`]);
});

test("an incomplete publish lists what is missing", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "INCOMPLETE", details: "photos,price" } });
  expect(await publishProduct(PID)).toEqual({ ok: false, errors: { form: "أكمل قبل النشر: صورة واحدة على الأقل، السعر" } });
});

test("publishing reports whether it went to review", async () => {
  rpc.mockResolvedValueOnce({ data: "pending_review", error: null });
  expect(await publishProduct(PID)).toEqual({ ok: true, message: "أُرسل المنتج للمراجعة، سننشره بعد اعتماده" });
  rpc.mockResolvedValueOnce({ data: "published", error: null });
  expect(await publishProduct(PID)).toEqual({ ok: true, message: "تم نشر المنتج" });
});
