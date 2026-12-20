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
/** Riyals text → halalas in 0..100000, or null when out of range or not a number. Empty = 0 (free delivery). */
function feeHalalas(raw: unknown): number | null {
  const v = digits(raw);
  try {
    const fee = v === "" ? 0 : toHalalas(v);
    return fee >= 0 && fee <= 100000 ? fee : null;
  } catch {
    return null;
  }
}
const okMinutes = (v: string) => /^\d+$/.test(v) && Number(v) >= 5 && Number(v) <= 600;
const FEE_RANGE = "رسوم التوصيل بين 0 و1000 ريال";
const MINUTES_RANGE = "زمن الوصول بالدقائق بين 5 و600";

/** Checkboxes `city_<id>` with `fee_<id>` (riyals, empty = free) and `minutes_<id>`; unchecked cities are ignored. */
export function parseCoverage(raw: Record<string, unknown>): Parsed<"coverage", CoverageRow[]> {
  const ids = Object.keys(raw).map((k) => /^city_(\d+)$/.exec(k)?.[1]).filter((v): v is string => !!v && !!raw[`city_${v}`]);
  if (!ids.length) return { ok: false, errors: { coverage: "اختر مدينة واحدة على الأقل" } };
  const rows: CoverageRow[] = [];
  for (const c of ids.map(Number).sort((a, b) => a - b)) {
    const minutes = digits(raw[`minutes_${c}`]);
    if (!okMinutes(minutes)) return { ok: false, errors: { coverage: MINUTES_RANGE } };
    const fee = feeHalalas(raw[`fee_${c}`]);
    if (fee === null) return { ok: false, errors: { coverage: FEE_RANGE } };
    rows.push({ cityId: c, deliveryFee: fee, travelMinutes: Number(minutes) });
  }
  return { ok: true, data: rows };
}

export type DistrictRate = { districtId: number; deliveryFee: number; travelMinutes: number };
/** Optional per-district prices `dfee_<id>` and `dmin_<id>`: both filled sets the district's own price, both blank keeps the city's. */
export function parseDistrictRates(raw: Record<string, unknown>): Parsed<"coverage", DistrictRate[]> {
  const ids = [...new Set(Object.keys(raw).map((k) => /^d(?:fee|min)_(\d+)$/.exec(k)?.[1]).filter((v): v is string => !!v))]
    .map(Number).sort((a, b) => a - b);
  const rows: DistrictRate[] = [];
  for (const d of ids) {
    const fee = digits(raw[`dfee_${d}`]), minutes = digits(raw[`dmin_${d}`]);
    if (fee === "" && minutes === "") continue;
    if (fee === "" || minutes === "") return { ok: false, errors: { coverage: "أدخل رسوم التوصيل وزمن الوصول للحي معاً، أو اتركهما فارغين" } };
    const halalas = feeHalalas(fee);
    if (halalas === null) return { ok: false, errors: { coverage: FEE_RANGE } };
    if (!okMinutes(minutes)) return { ok: false, errors: { coverage: MINUTES_RANGE } };
    rows.push({ districtId: d, deliveryFee: halalas, travelMinutes: Number(minutes) });
  }
  return { ok: true, data: rows };
}

/** Cash on arrival comes in two kinds, one at a time: no deposit, or a deposit (set by Jolt) paid to Jolt first. */
export function parsePaymentMethods(raw: Record<string, unknown>): Parsed<"methods", { acceptsCash: boolean; acceptsOnline: boolean; depositRequired: boolean }> {
  const cash = !!raw.cash, deposit = !!raw.deposit, acceptsOnline = !!raw.online;
  if (!cash && !deposit && !acceptsOnline) return { ok: false, errors: { methods: "اختر طريقة دفع واحدة على الأقل" } };
  if (cash && deposit) return { ok: false, errors: { methods: "اختر الكاش بدون عربون أو العربون عبر Jolt، لا الاثنين" } };
  return { ok: true, data: { acceptsCash: cash || deposit, acceptsOnline, depositRequired: deposit } };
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
