import { z } from "zod";
import { toHalalas } from "@/lib/money";
import { normalizeSaudiMobile } from "@/lib/phone";
import { digits, money, run, str, type Parsed } from "@/lib/onboarding/schemas";

const trimmed = (v: unknown) => str(v).trim();
const optText = (max: number, msg: string) =>
  z.preprocess(trimmed, z.string().max(max, msg)).transform((v) => (v === "" ? null : v));
const id = (msg: string) => z.preprocess(digits, z.string().regex(/^[1-9]\d*$/, msg)).transform(Number);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v !== "" ? [v] : []);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export type BusinessData = { businessName: string; crNumber: string | null; contactPhone: string; cityId: number; description: string | null };
export function parseBusiness(raw: Record<string, unknown>): Parsed<"business_name" | "cr_number" | "contact_phone" | "city" | "description", BusinessData> {
  const schema = z.object({
    business_name: z.preprocess(trimmed, z.string().min(2, "اكتب اسم المنشأة (2–80 حرفاً)").max(80, "اكتب اسم المنشأة (2–80 حرفاً)")),
    cr_number: z.preprocess(digits, z.string().refine((v) => v === "" || /^\d{10}$/.test(v), "رقم السجل التجاري 10 أرقام")),
    contact_phone: z.preprocess((v) => normalizeSaudiMobile(str(v)) ?? "", z.string().min(1, "أدخل رقم جوال سعودي يبدأ بـ 05")),
    city: id("اختر المدينة"),
    description: optText(500, "الوصف طويل جداً (500 حرف كحد أقصى)"),
  }).transform((d) => ({
    businessName: d.business_name, crNumber: d.cr_number === "" ? null : d.cr_number, contactPhone: d.contact_phone,
    cityId: d.city, description: d.description,
  }));
  return run(schema, raw);
}

export type CoverageRow = { cityId: number; deliveryFee: number; travelMinutes: number };
/** Checkboxes `city_<id>` with `fee_<id>` (riyals, empty = free) and `minutes_<id>`; unchecked cities are ignored. */
export function parseCoverage(raw: Record<string, unknown>): Parsed<"coverage", CoverageRow[]> {
  const ids = Object.keys(raw).map((k) => /^city_(\d+)$/.exec(k)?.[1]).filter((v): v is string => !!v && !!raw[`city_${v}`]);
  if (!ids.length) return { ok: false, errors: { coverage: "اختر مدينة واحدة على الأقل" } };
  const rows: CoverageRow[] = [];
  for (const c of ids.map(Number).sort((a, b) => a - b)) {
    const minutes = digits(raw[`minutes_${c}`]);
    if (!/^\d+$/.test(minutes) || Number(minutes) < 5 || Number(minutes) > 600) {
      return { ok: false, errors: { coverage: "زمن الوصول بالدقائق بين 5 و600" } };
    }
    const feeRaw = digits(raw[`fee_${c}`]);
    let fee = 0;
    try {
      fee = feeRaw === "" ? 0 : toHalalas(feeRaw);
    } catch {
      fee = -1;
    }
    if (fee < 0 || fee > 100000) return { ok: false, errors: { coverage: "رسوم التوصيل بين 0 و1000 ريال" } };
    rows.push({ cityId: c, deliveryFee: fee, travelMinutes: Number(minutes) });
  }
  return { ok: true, data: rows };
}

export function parsePaymentMethods(raw: Record<string, unknown>): Parsed<"methods", { acceptsCash: boolean; acceptsOnline: boolean }> {
  const acceptsCash = !!raw.cash, acceptsOnline = !!raw.online;
  if (!acceptsCash && !acceptsOnline) return { ok: false, errors: { methods: "اختر طريقة دفع واحدة على الأقل" } };
  return { ok: true, data: { acceptsCash, acceptsOnline } };
}

export const SERVICE_PRICE_MSG = "أدخل السعر بالريال، مثل 350";
export type ServiceData = {
  name: string; categoryId: number; description: string | null; price: number; durationMinutes: number | null;
  deliveryTerms: string | null; setupTerms: string | null;
};
export function parseService(raw: Record<string, unknown>): Parsed<"name" | "category" | "description" | "price" | "duration" | "delivery_terms" | "setup_terms", ServiceData> {
  const terms = optText(300, "النص طويل جداً (300 حرف كحد أقصى)");
  const schema = z.object({
    name: z.preprocess(trimmed, z.string().min(2, "اكتب اسم الخدمة (2–80 حرفاً)").max(80, "اكتب اسم الخدمة (2–80 حرفاً)")),
    category: id("اختر القسم"),
    description: optText(1000, "الوصف طويل جداً (1000 حرف كحد أقصى)"),
    price: money(SERVICE_PRICE_MSG).refine((v) => v !== null && v <= 10000000, SERVICE_PRICE_MSG),
    duration: z.preprocess(digits, z.string().refine((v) => v === "" || (/^\d+$/.test(v) && +v >= 15 && +v <= 1440), "المدة بالدقائق بين 15 و1440")),
    delivery_terms: terms,
    setup_terms: terms,
  }).transform((d) => ({
    name: d.name, categoryId: d.category, description: d.description, price: d.price as number,
    durationMinutes: d.duration === "" ? null : Number(d.duration), deliveryTerms: d.delivery_terms, setupTerms: d.setup_terms,
  }));
  return run(schema, raw);
}

export type AvailabilityData = { weekdays: number[]; start: string; end: string };
export function parseAvailability(raw: Record<string, unknown>): Parsed<"weekdays" | "start" | "end", AvailabilityData> {
  const weekdays = [...new Set(list(raw.weekdays).filter((d) => /^[0-6]$/.test(d)).map(Number))].sort((a, b) => a - b);
  if (!weekdays.length) return { ok: false, errors: { weekdays: "اختر يوماً واحداً على الأقل" } };
  const start = digits(raw.start), end = digits(raw.end);
  if (!TIME.test(start)) return { ok: false, errors: { start: "اختر وقت البداية" } };
  if (!TIME.test(end) || end <= start) return { ok: false, errors: { end: "وقت النهاية بعد وقت البداية" } };
  return { ok: true, data: { weekdays, start, end } };
}
export const MAX_SERVICE_PHOTOS = 10;
