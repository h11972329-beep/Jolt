import { z } from "zod";

export const AUDIENCES = [
  { value: "all", label: "الجميع" },
  { value: "owners", label: "أصحاب الشاليهات" },
  { value: "suppliers", label: "الموردون" },
  { value: "providers", label: "مقدمو الخدمات" },
  { value: "user", label: "حساب محدد" },
] as const;
export type Audience = (typeof AUDIENCES)[number]["value"];
export const AUDIENCE_LABEL: Record<string, string> = Object.fromEntries(AUDIENCES.map((a) => [a.value, a.label]));

export type Account = { id: string; name: string; email: string | null; roles: string[] };
export type SentMessage = { id: string; audience: string; title: string; body: string; recipients: number; createdAt: string; target: string | null };

const text = (min: number, max: number, msg: string) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string().min(min, msg).max(max, msg));

export const messageSchema = z.object({
  audience: z.enum(["all", "owners", "suppliers", "providers", "user"], { error: "اختر المستلمين" }),
  user: z.preprocess((v) => (typeof v === "string" && v ? v : null), z.uuid().nullable()),
  title: text(3, 80, "العنوان بين 3 و80 حرفاً"),
  body: text(3, 1000, "نص الرسالة بين 3 و1000 حرف"),
}).refine((m) => m.audience !== "user" || m.user !== null, { message: "اختر الحساب الذي تُرسل إليه", path: ["user"] });
