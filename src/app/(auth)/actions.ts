"use server";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getFlags } from "@/lib/flags.server";
import { parseEmailOnly, parseLogin, parseNewPassword, parseSignup } from "@/lib/auth/schemas";
import { authErrorMessage, signupErrorMessage } from "@/lib/auth/errors";
import { safeNext } from "@/lib/auth/redirect";
import { homeForRoles } from "@/lib/auth/roles";
import { loadProfile } from "@/lib/auth/profile.server";
import { siteUrl } from "@/lib/site-url";

export type AuthState = {
  ok: boolean;
  errors?: Record<string, string>;
  /** Echoed back so the form keeps what was typed. Never holds the password. */
  values?: { fullName?: string; phone?: string; email?: string };
  needsConfirmation?: boolean;
  message?: string;
  /** Where the client goes after a success it confirms with a toast. */
  redirectTo?: string;
};

const SUSPENDED = "تم إيقاف حسابك، تواصل مع Jolt";
const CLOSED = "التسجيل مغلق حالياً";
const text = (form: FormData, k: string) => String(form.get(k) ?? "");

export async function signUp(role: "owner" | "provider", _prev: AuthState, form: FormData): Promise<AuthState> {
  if (role !== "owner" && role !== "provider") return { ok: false, errors: { form: CLOSED } };
  const values = { fullName: text(form, "fullName"), phone: text(form, "phone"), email: text(form, "email") };

  const flags = await getFlags();
  if (!(role === "owner" ? flags.owner_signup : flags.provider_signup)) return { ok: false, errors: { form: CLOSED }, values };

  const parsed = parseSignup({ ...values, password: text(form, "password") });
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values };
  const { fullName, phone, email, password } = parsed.data;

  const sb = await createServerSupabase();
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName, phone, role },
      emailRedirectTo: `${siteUrl()}/auth/callback?next=/${role}`,
    },
  });
  if (error) {
    // The cached flags may be stale; ask the database directly before choosing the copy.
    const { data: open } = await sb.rpc("flag", { k: role === "owner" ? "owner_signup" : "provider_signup" });
    return { ok: false, errors: { form: signupErrorMessage(error, open !== false) }, values };
  }
  if (!data.session) return { ok: true, needsConfirmation: true, message: "أرسلنا رابط تأكيد إلى بريدك", values: { email } };
  redirect(`/${role}`);
}

export async function logIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  const values = { email: text(form, "email") };
  const parsed = parseLogin({ ...values, password: text(form, "password") });
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values };

  const sb = await createServerSupabase();
  const { data, error } = await sb.auth.signInWithPassword(parsed.data);
  if (error || !data.user) return { ok: false, errors: { form: authErrorMessage(error ?? {}) }, values };

  const profile = await loadProfile(sb, data.user.id);
  if (!profile || profile.status === "suspended") {
    await sb.auth.signOut();
    return { ok: false, errors: { form: profile ? SUSPENDED : authErrorMessage({}) }, values };
  }
  redirect(safeNext(text(form, "next")) ?? homeForRoles(profile.roles));
}

export async function logOut(): Promise<void> {
  const sb = await createServerSupabase();
  await sb.auth.signOut();
  redirect("/");
}

const RESET_SENT = "إذا كان البريد مسجلاً فستصلك رسالة لإعادة التعيين";

/** Sends a reset link. Answers the same whether or not the email has an account (no enumeration). */
export async function requestReset(_prev: AuthState, form: FormData): Promise<AuthState> {
  const values = { email: text(form, "email") };
  const parsed = parseEmailOnly(values);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, values };
  const sb = await createServerSupabase();
  const { error } = await sb.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${siteUrl()}/auth/callback?next=/reset-password`,
  });
  // Only throttling is reported; any other outcome looks like success.
  if (error && (error.status === 429 || error.code?.startsWith("over_"))) {
    return { ok: false, errors: { form: authErrorMessage(error) }, values };
  }
  return { ok: true, message: RESET_SENT, values };
}

export async function updatePassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = parseNewPassword({ password: text(form, "password"), confirm: text(form, "confirm") });
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const sb = await createServerSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return { ok: false, errors: { form: "انتهت صلاحية الرابط" } };
  const { error } = await sb.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const msg = error.code === "same_password" ? "اختر كلمة مرور مختلفة عن السابقة" : authErrorMessage(error);
    return { ok: false, errors: { form: msg } };
  }
  const profile = await loadProfile(sb, auth.user.id);
  return { ok: true, message: "تم تغيير كلمة المرور", redirectTo: homeForRoles(profile?.roles ?? []) };
}
