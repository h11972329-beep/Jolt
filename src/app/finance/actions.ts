"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { BANK_DOC_MAX, BANK_DOC_TYPES, parseBankAccount, type BankState, type BankStatus, type DocState } from "@/lib/finance/schemas";
import type { Beneficiary } from "@/lib/finance/data.server";

const PAGE: Record<Beneficiary, string> = { owner: "/owner/earnings", provider: "/provider/earnings" };

/** The caller's holder id for `kind` (their user id as an owner, their provider id as a provider). */
async function holder(kind: Beneficiary): Promise<string | null> {
  const user = await requireRole(kind);
  if (kind === "owner") return user.id;
  const sb = await createServerSupabase();
  const { data } = await sb.from("service_providers").select("id").eq("user_id", user.id).maybeSingle();
  return data?.id ?? null;
}

export async function saveBankAccount(kind: Beneficiary, _prev: BankState, fd: FormData): Promise<BankState> {
  const holderId = await holder(kind);
  const values = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
  if (!holderId) return { ok: false, values, errors: { form: "أكمل بيانات المنشأة أولاً." } };
  const r = parseBankAccount(fd);
  if (!r.ok) return { ok: false, values, errors: r.errors };
  const sb = await createServerSupabase();
  const row = { bank_name: r.data.bankName, iban: r.data.iban, beneficiary_name: r.data.beneficiaryName, national_id_last4: r.data.nationalIdLast4 };
  const { data: existing } = await sb.from("bank_accounts").select("id")
    .eq("holder_type", kind).eq("holder_id", holderId).order("created_at").limit(1).maybeSingle();
  const { data, error } = existing
    ? await sb.from("bank_accounts").update(row).eq("id", existing.id).select("verification_status").single()
    : await sb.from("bank_accounts").insert({ ...row, holder_type: kind, holder_id: holderId, verification_status: "pending" })
        .select("verification_status").single();
  if (error || !data) return { ok: false, values, errors: { form: "تعذّر حفظ الحساب، حاول مرة أخرى." } };
  revalidatePath(PAGE[kind]);
  return { ok: true, status: data.verification_status as BankStatus };
}

export async function uploadBankDoc(kind: Beneficiary, _prev: DocState, fd: FormData): Promise<DocState> {
  const holderId = await holder(kind);
  if (!holderId) return { ok: false, error: "أكمل بيانات المنشأة أولاً." };
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "اختر ملفاً." };
  if (!(BANK_DOC_TYPES as readonly string[]).includes(file.type)) return { ok: false, error: "الملف يجب أن يكون PDF أو صورة." };
  if (file.size > BANK_DOC_MAX) return { ok: false, error: "الحد الأقصى 5 ميجابايت." };
  const sb = await createServerSupabase();
  const { data: acct } = await sb.from("bank_accounts").select("id, verification_status, verification_doc_path")
    .eq("holder_type", kind).eq("holder_id", holderId).order("created_at").limit(1).maybeSingle();
  if (!acct) return { ok: false, error: "احفظ الحساب أولاً." };
  const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
  const path = `${kind}/${holderId}/${Date.now()}.${ext}`;
  const up = await sb.storage.from("bank-docs").upload(path, file, { contentType: file.type });
  if (up.error) return { ok: false, error: "تعذّر رفع الملف، حاول مرة أخرى." };
  // New proof puts an unverified or rejected account up for review; a verified one stays verified.
  const status = acct.verification_status === "verified" ? "verified" : "pending";
  const { error } = await sb.from("bank_accounts").update({ verification_doc_path: path, verification_status: status }).eq("id", acct.id);
  if (error) {
    await sb.storage.from("bank-docs").remove([path]);
    return { ok: false, error: "تعذّر حفظ المستند، حاول مرة أخرى." };
  }
  if (acct.verification_doc_path) await sb.storage.from("bank-docs").remove([acct.verification_doc_path]);
  revalidatePath(PAGE[kind]);
  return { ok: true };
}
