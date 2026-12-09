import { z } from "zod";
import { PRICE_MSG, digits, money, run, str, type Parsed } from "@/lib/onboarding/schemas";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
const date = (msg: string) => z.preprocess(str, z.string().regex(ISO, msg));
const price = money(PRICE_MSG).refine((v) => v !== null, PRICE_MSG).transform((v) => v as number);

export type SeasonData = { from: string; to: string; price: number; minNights: number | null };
export function parseSeason(raw: Record<string, unknown>): Parsed<"from" | "to" | "price" | "min_nights", SeasonData> {
  const schema = z.object({
    from: date("اختر تاريخ البداية"),
    to: date("اختر تاريخ النهاية"),
    price,
    min_nights: z.preprocess(digits, z.string().refine((v) => v === "" || (/^\d+$/.test(v) && +v >= 1 && +v <= 30), "الحد الأدنى بين 1 و30 ليلة"))
      .transform((v) => (v === "" ? null : Number(v))),
  }).superRefine((d, ctx) => {
    const span = (Date.parse(d.to) - Date.parse(d.from)) / DAY;
    if (span < 0) ctx.addIssue({ code: "custom", path: ["to"], message: "تاريخ النهاية قبل البداية" });
    else if (span > 366) ctx.addIssue({ code: "custom", path: ["to"], message: "الموسم أطول من سنة" });
  }).transform((d) => ({ from: d.from, to: d.to, price: d.price, minNights: d.min_nights }));
  return run(schema, raw);
}

export function parseDateRule(raw: Record<string, unknown>): Parsed<"date" | "price", { date: string; price: number }> {
  return run(z.object({ date: date("اختر التاريخ"), price }), raw);
}

export function parseCaption(text: unknown): Parsed<"caption", string | null> {
  return run(z.object({
    caption: z.preprocess((v) => str(v).trim(), z.string().max(140, "الوصف 140 حرفاً كحد أقصى")).transform((v) => v || null),
  }).transform((d) => d.caption), { caption: text });
}

export function parseMinNights(v: unknown): Parsed<"min_nights", number> {
  return run(z.object({
    min_nights: z.preprocess(digits, z.string().refine((s) => /^\d+$/.test(s) && +s >= 1 && +s <= 30, "الحد الأدنى بين 1 و30 ليلة")).transform(Number),
  }).transform((d) => d.min_nights), { min_nights: v });
}
