import { z } from "zod";
import { normalizeSaudiMobile } from "@/lib/phone";

export { normalizeSaudiMobile };

export type InquiryField = "name" | "phone" | "email" | "message" | "form";
export type InquiryErrors = Partial<Record<InquiryField, string>>;
export type InquiryData = { name: string; phone: string | null; email: string | null; message: string };
export type InquiryResult = { ok: true; data: InquiryData } | { ok: true; spam: true } | { ok: false; errors: InquiryErrors };

const optional = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);

export const inquirySchema = z
  .object({
    name: z.string().trim().min(1, "الاسم مطلوب").max(120, "الاسم طويل جداً"),
    phone: z.preprocess(optional, z.string().transform((v, ctx) => {
      const n = normalizeSaudiMobile(v);
      if (!n) ctx.addIssue({ code: "custom", message: "رقم الجوال غير صحيح" });
      return n ?? v;
    }).optional()),
    email: z.preprocess(
      (v) => optional(v)?.toLowerCase(),
      z.string().email("البريد الإلكتروني غير صحيح").max(254, "البريد الإلكتروني غير صحيح").optional(),
    ),
    message: z.string().trim().min(1, "اكتب رسالتك").max(4000, "الرسالة طويلة جداً"),
  })
  .refine((d) => d.phone || d.email, { message: "أدخل رقم الجوال أو البريد الإلكتروني", path: ["form"] });

/** Validates raw form input. A filled honeypot (`website`) is reported as spam so the caller can skip the insert. */
export function parseInquiry(raw: Record<string, unknown>): InquiryResult {
  if (typeof raw.website === "string" && raw.website.trim() !== "") return { ok: true, spam: true };
  const r = inquirySchema.safeParse({
    name: raw.name ?? "",
    phone: raw.phone,
    email: raw.email,
    message: raw.message ?? "",
  });
  if (!r.success) {
    const errors: InquiryErrors = {};
    for (const issue of r.error.issues) {
      const key = (issue.path[0] ?? "form") as InquiryField;
      errors[key] ??= issue.message;
    }
    return { ok: false, errors };
  }
  return { ok: true, data: { name: r.data.name, phone: r.data.phone ?? null, email: r.data.email ?? null, message: r.data.message } };
}
