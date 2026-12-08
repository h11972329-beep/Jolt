"use server";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getFlags } from "@/lib/flags.server";
import { parseLogin, parseSignup } from "@/lib/auth/schemas";
import { authErrorMessage } from "@/lib/auth/errors";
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
  if (error) return { ok: false, errors: { form: authErrorMessage(error) }, values };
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
