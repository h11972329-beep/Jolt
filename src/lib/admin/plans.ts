import { z } from "zod";
import { toLatinDigits } from "@/lib/digits";

export type AdminPlan = {
  key: string; name: string; description: string | null; price: number;
  services: boolean; partner: boolean; active: boolean; subscribers: number;
};

const on = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const PRICE = "أدخل السعر الشهري بالريال، مثل 150";

/** An owner plan as the admin types it: price in whole riyals, stored as halalas. */
export const planSchema = z.object({
  key: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null),
    z.string().regex(/^[a-z0-9_-]{1,40}$/, "طلب غير صالح").nullable()),
  name: z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string().min(2, "اسم الباقة بين حرفين و40 حرفاً").max(40, "اسم الباقة بين حرفين و40 حرفاً")),
  description: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null),
    z.string().max(200, "الوصف 200 حرف على الأكثر").nullable()),
  price: z.preprocess((v) => {
    const s = toLatinDigits(String(v ?? "")).trim();
    return /^\d{1,5}$/.test(s) ? Number(s) : NaN;
  }, z.number({ error: PRICE }).int(PRICE).min(1, PRICE).max(99999, PRICE)).transform((r) => r * 100),
  services: on,
  partner: on,
  active: on,
});
export type PlanInput = z.infer<typeof planSchema>;
