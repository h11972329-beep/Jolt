"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadMySupplier } from "@/lib/supplier/data.server";
import { supplierErrorMessage } from "@/lib/supplier/errors";

type Result = { ok: boolean; errors?: { form?: string } };

/** Stores the uploaded logo path and removes the previous logo file. */
export async function setSupplierLogo(path: string | null): Promise<Result> {
  await requireRole("supplier");
  const me = await loadMySupplier();
  if (!me) return { ok: false, errors: { form: "ابدأ ببيانات المنشأة" } };
  const sb = await createServerSupabase();
  const { error } = await sb.rpc("set_supplier_logo", { p_path: path });
  if (error) return { ok: false, errors: { form: supplierErrorMessage(error) } };
  if (me.logoPath && me.logoPath !== path) await sb.storage.from("supplier-media").remove([me.logoPath]);
  revalidatePath("/supplier", "layout");
  return { ok: true };
}
