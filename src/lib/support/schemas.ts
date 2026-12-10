import { z } from "zod";

export const complaintSchema = z.object({
  subject: z.string().trim().min(3, "اكتب عنواناً من 3 أحرف على الأقل").max(120, "العنوان طويل، 120 حرفاً على الأكثر"),
  body: z.string().trim().min(10, "اكتب التفاصيل في 10 أحرف على الأقل").max(2000, "التفاصيل طويلة، 2000 حرف على الأكثر"),
});

export type ComplaintState = { ok: boolean; message?: string; errors?: Record<string, string>; at?: number };

/** Validated complaint fields from a form, or the first message per field. */
export function parseComplaint(fd: FormData): { ok: true; data: z.infer<typeof complaintSchema> } | { ok: false; errors: Record<string, string> } {
  const r = complaintSchema.safeParse({ subject: String(fd.get("subject") ?? ""), body: String(fd.get("body") ?? "") });
  if (r.success) return { ok: true, data: r.data };
  const errors: Record<string, string> = {};
  for (const i of r.error.issues) errors[String(i.path[0])] ??= i.message;
  return { ok: false, errors };
}
