"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { messageSchema, type Account } from "@/lib/admin/messages";

type Result = { ok: boolean; message?: string };

/** Sends a message from Jolt to an audience or one account: in the bell, and as a phone notification where it is on. */
export async function sendMessage(_prev: Result, fd: FormData): Promise<Result> {
  await requireRole("admin");
  const parsed = messageSchema.safeParse({ audience: fd.get("audience"), user: fd.get("user"), title: fd.get("title"), body: fd.get("body") });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "تحقّق من الرسالة" };
  const m = parsed.data;
  const sb = await createServerSupabase();
  const { data, error } = await sb.rpc("admin_send_message", { p_audience: m.audience, p_user: m.audience === "user" ? m.user : null, p_title: m.title, p_body: m.body });
  if (error) return { ok: false, message: error.message.includes("NOT_FOUND") ? "الحساب غير موجود أو موقوف" : "تعذّر الإرسال، حاول مرة أخرى" };
  revalidatePath("/admin/messages");
  const n = Number((data as { recipients?: number } | null)?.recipients ?? 0);
  return { ok: true, message: n ? `أُرسلت الرسالة إلى ${n} حساب` : "أُرسلت الرسالة، ولا يوجد مستلمون في هذه الفئة حالياً" };
}

export async function findAccounts(q: string): Promise<Account[]> {
  await requireRole("admin");
  const term = String(q ?? "").trim().slice(0, 60);
  if (term.length < 2) return [];
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("admin_find_accounts", { p_q: term });
  return ((data ?? []) as Record<string, unknown>[]).map((a) => ({ id: String(a.id), name: String(a.name ?? ""), email: (a.email as string | null) ?? null,
    roles: (a.roles as string[] | null) ?? [] }));
}
