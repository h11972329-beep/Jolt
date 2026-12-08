import { z } from "zod";
import { normalizeSaudiMobile } from "@/lib/phone";

export const PASSWORD_RULE = "كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي حرفاً ورقماً";
const EMAIL_BAD = "البريد الإلكتروني غير صحيح";

type Result<F extends string, D> = { ok: true; data: D } | { ok: false; errors: Partial<Record<F | "form", string>> };

const str = (v: unknown) => (typeof v === "string" ? v : "");

const email = z.preprocess(
  (v) => str(v).trim().toLowerCase(),
  z.string().email(EMAIL_BAD).max(254, EMAIL_BAD),
);
// Supabase (bcrypt) uses at most 72 bytes of a password.
const newPassword = z
  .string()
  .refine((p) => p.length >= 8 && /\p{L}/u.test(p) && /\p{Nd}/u.test(p), PASSWORD_RULE)
  .refine((p) => new TextEncoder().encode(p).length <= 72, "كلمة المرور طويلة جداً");

function run<F extends string, D>(schema: z.ZodType<D>, raw: Record<string, unknown>): Result<F, D> {
  const r = schema.safeParse(raw);
  if (r.success) return { ok: true, data: r.data };
  const errors: Partial<Record<F | "form", string>> = {};
  for (const issue of r.error.issues) {
    const key = (issue.path[0] ?? "form") as F | "form";
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}

export type SignupData = { fullName: string; phone: string; email: string; password: string };
export type SignupField = keyof SignupData;

const signupSchema = z.object({
  fullName: z.preprocess((v) => str(v).trim(), z.string().min(2, "الاسم قصير جداً").max(120, "الاسم طويل جداً")),
  phone: z.preprocess((v) => str(v), z.string().transform((v, ctx) => {
    const n = normalizeSaudiMobile(v);
    if (!n) ctx.addIssue({ code: "custom", message: "رقم الجوال غير صحيح" });
    return n ?? v;
  })),
  email,
  password: z.preprocess(str, newPassword),
});

export function parseSignup(raw: Record<string, unknown>): Result<SignupField, SignupData> {
  return run(signupSchema, raw);
}

const loginSchema = z.object({
  email,
  password: z.preprocess(str, z.string().min(1, "أدخل كلمة المرور")),
});

export function parseLogin(raw: Record<string, unknown>): Result<"email" | "password", { email: string; password: string }> {
  return run(loginSchema, raw);
}

export function parseEmailOnly(raw: Record<string, unknown>): Result<"email", { email: string }> {
  return run(z.object({ email }), raw);
}

const newPasswordSchema = z
  .object({ password: z.preprocess(str, newPassword), confirm: z.preprocess(str, z.string()) })
  .refine((d) => d.password === d.confirm, { message: "كلمتا المرور غير متطابقتين", path: ["confirm"] })
  .transform((d) => ({ password: d.password }));

export function parseNewPassword(raw: Record<string, unknown>): Result<"password" | "confirm", { password: string }> {
  return run(newPasswordSchema, raw);
}
