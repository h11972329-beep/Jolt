import { z } from "zod";
import { toLatinDigits } from "@/lib/digits";
import { normalizeSaudiMobile } from "@/lib/phone";
import { run, str, type Parsed } from "@/lib/onboarding/schemas";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const get = (fd: FormData, k: string) => str(fd.get(k)).trim();

export type Selection = { checkIn: string; checkOut: string | null; periodId: string | null };

/** Dates (night unit) or a day and a period (period unit). The unit comes from the hidden `unit` field. */
export function parseSelection(fd: FormData): Parsed<"check_in" | "check_out" | "period_id", Selection> {
  const unit = get(fd, "unit") === "period" ? "period" : "night";
  const checkIn = get(fd, "check_in");
  if (!DATE.test(checkIn)) return { ok: false, errors: { check_in: "اختر تاريخ الوصول" } };
  if (unit === "period") {
    const periodId = get(fd, "period_id");
    if (!UUID.test(periodId)) return { ok: false, errors: { period_id: "اختر فترة من القائمة" } };
    return { ok: true, data: { checkIn, checkOut: null, periodId } };
  }
  const checkOut = get(fd, "check_out");
  if (!DATE.test(checkOut) || checkOut <= checkIn) return { ok: false, errors: { check_out: "اختر تاريخ المغادرة بعد الوصول" } };
  return { ok: true, data: { checkIn, checkOut, periodId: null } };
}

export type Guest = { name: string; phone: string; guests: number; notes: string | null };

export function parseGuest(fd: FormData, maxGuests: number): Parsed<"name" | "phone" | "guests" | "notes", Guest> {
  const schema = z.object({
    name: z.string().trim().min(2, "اكتب اسمك").max(80, "اكتب اسمك"),
    phone: z.string().transform((v, ctx) => normalizeSaudiMobile(v) ?? (ctx.addIssue({ code: "custom", message: "رقم جوال سعودي يبدأ بـ 05" }), z.NEVER)),
    guests: z.string().transform((v, ctx) => {
      const n = Number(toLatinDigits(v.trim()));
      if (Number.isInteger(n) && n >= 1 && n <= maxGuests) return n;
      ctx.addIssue({ code: "custom", message: `عدد الضيوف بين 1 و ${maxGuests}` });
      return z.NEVER;
    }),
    notes: z.string().trim().max(500, "الملاحظات 500 حرف كحد أقصى").transform((v) => v || null),
  });
  return run(schema, { name: get(fd, "name"), phone: get(fd, "phone"), guests: get(fd, "guests"), notes: get(fd, "notes") });
}

/** Six digits (Arabic digits accepted), or null. */
export function parseOtp(code: string): string | null {
  const v = toLatinDigits(code.trim());
  return /^\d{6}$/.test(v) ? v : null;
}
