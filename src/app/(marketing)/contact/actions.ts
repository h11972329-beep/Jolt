"use server";
import { createPublicSupabase } from "@/lib/supabase/public";
import { parseInquiry, type InquiryErrors } from "@/lib/inquiry";

export type InquiryState = { ok: boolean; errors?: InquiryErrors; values?: Record<string, string>; submittedAt?: number };

const FIELDS = ["name", "phone", "email", "message", "website"] as const;

export async function submitInquiry(_prev: InquiryState, form: FormData): Promise<InquiryState> {
  const raw = Object.fromEntries(FIELDS.map((f) => [f, String(form.get(f) ?? "")]));
  const parsed = parseInquiry(raw);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values: raw };
  if ("spam" in parsed) return { ok: true, submittedAt: Date.now() };

  const sb = createPublicSupabase();
  // Anon may only insert (RLS), so no `.select()` after the insert.
  const { error } = sb ? await sb.from("inquiries").insert(parsed.data) : { error: new Error("not configured") };
  if (error) return { ok: false, errors: { form: "تعذر الإرسال، حاول مرة أخرى" }, values: raw };
  return { ok: true, submittedAt: Date.now() };
}
