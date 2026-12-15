import { z } from "zod";
import { toLatinDigits } from "@/lib/digits";
import { toHalalas } from "@/lib/money";
import { parseLocation } from "@/lib/onboarding/location";
import { slugError } from "@/lib/onboarding/slug";

type Errors<F extends string> = Partial<Record<F | "form", string>>;
export type Parsed<F extends string, D> = { ok: true; data: D } | { ok: false; errors: Errors<F> };

export const str = (v: unknown) => (typeof v === "string" ? v : "");
const trimmed = (v: unknown) => str(v).trim();
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v !== "" ? [v] : []);
export const digits = (v: unknown) => toLatinDigits(trimmed(v));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function run<F extends string, D>(schema: z.ZodType<D>, input: unknown): Parsed<F, D> {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, data: r.data };
  const errors: Errors<F> = {};
  for (const issue of r.error.issues) {
    const key = (issue.path[0] ?? "form") as F | "form";
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}

/** Optional whole number ≥ min; "" → null. Arabic digits accepted. */
const optInt = (min: number, msg: string) =>
  z.preprocess(digits, z.string().refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= min), msg))
    .transform((v) => (v === "" ? null : Number(v)));

/** Riyals → halalas; "" → null. */
export const money = (msg: string) =>
  z.preprocess(digits, z.string().transform((v, ctx) => {
    if (v === "") return null;
    try {
      const h = toHalalas(v);
      if (h > 0) return h;
    } catch {}
    ctx.addIssue({ code: "custom", message: msg });
    return z.NEVER;
  }));

export const PRICE_MSG = "أدخل السعر بالريال، مثل 850";

// Step 1 — details
export type DetailsData = {
  name: string; type: "chalet" | "rest_house" | "villa"; cityId: number; address: string; description: string;
  lat: number | null; lng: number | null; slug: string; districtId: number | null;
};
export function parseDetails(raw: Record<string, unknown>): Parsed<"name" | "type" | "city" | "district" | "address" | "description" | "location" | "slug", DetailsData> {
  const schema = z.object({
    name: z.preprocess(trimmed, z.string().min(2, "اسم الشاليه قصير جداً").max(80, "اسم الشاليه طويل جداً")),
    type: z.preprocess((v) => str(v) || "chalet", z.enum(["chalet", "rest_house", "villa"], { message: "اختر نوع العقار" })),
    city: z.preprocess(digits, z.string().regex(/^\d+$/, "اختر المدينة")).transform(Number),
    // Optional; the database checks it is an active district of the chosen city.
    district: z.preprocess(digits, z.string().regex(/^\d*$/, "اختر الحي من القائمة")).transform((v) => (v === "" ? null : Number(v))),
    address: z.preprocess(trimmed, z.string().min(1, "أدخل العنوان").max(200, "العنوان طويل جداً")),
    description: z.preprocess(trimmed, z.string().min(1, "اكتب وصفاً للشاليه").max(2000, "الوصف طويل جداً")),
    location: z.preprocess(trimmed, z.string().transform((v, ctx) => {
      if (v === "") return null;
      const p = parseLocation(v);
      if (!p) ctx.addIssue({ code: "custom", message: "لم نتعرف على الموقع، الصق رابط خرائط Google أو الإحداثيات" });
      return p;
    })),
    slug: z.preprocess(trimmed, z.string().superRefine((v, ctx) => {
      const e = slugError(v);
      if (e) ctx.addIssue({ code: "custom", message: e });
    })),
  }).transform((d) => ({
    name: d.name, type: d.type, cityId: d.city, address: d.address, description: d.description,
    lat: d.location?.lat ?? null, lng: d.location?.lng ?? null, slug: d.slug, districtId: d.district,
  }));
  return run(schema, raw);
}

// Step 2 — facilities
export type FacilitiesData = { maxGuests: number; roomsCount: number | null; facilitiesCount: number | null; amenityIds: number[] };
export function parseFacilities(raw: Record<string, unknown>): Parsed<"max_guests" | "rooms_count" | "facilities_count" | "amenities", FacilitiesData> {
  const schema = z.object({
    max_guests: z.preprocess(digits, z.string().refine((v) => v !== "", "أدخل السعة").refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 2000), "السعة يجب أن تكون 1 على الأقل")).transform(Number),
    rooms_count: optInt(0, "أدخل رقماً صحيحاً"),
    facilities_count: optInt(0, "أدخل رقماً صحيحاً"),
    amenities: z.preprocess(list, z.array(z.string().regex(/^\d+$/)).max(50)).transform((a) => [...new Set(a.map(Number))]),
  }).transform((d) => ({ maxGuests: d.max_guests, roomsCount: d.rooms_count, facilitiesCount: d.facilities_count, amenityIds: d.amenities }));
  return run(schema, raw);
}

// Step 4 — pricing and times
export type Period = { name: string; start: string; end: string; price: number };
export type PricingData = {
  bookingUnit: "night" | "period"; basePrice: number | null; weekendPrice: number | null;
  checkIn: string; checkOut: string; workingDays: number[]; minNights: number; periods: Period[];
};
type PricingField = "booking_unit" | "base_price" | "weekend_price" | "check_in" | "check_out" | "working_days" | "min_nights" | "periods";
export function parsePricing(raw: Record<string, unknown>): Parsed<PricingField, PricingData> {
  const names = list(raw.period_name);
  const periodsRaw = names.map((name, i) => ({
    name: name.trim(), start: str(list(raw.period_start)[i]), end: str(list(raw.period_end)[i]), price: list(raw.period_price)[i] ?? "",
  })).filter((p) => p.name || p.price);
  const schema = z.object({
    booking_unit: z.preprocess((v) => str(v) || "night", z.enum(["night", "period"])),
    base_price: money(PRICE_MSG),
    weekend_price: money(PRICE_MSG),
    check_in: z.preprocess(str, z.string().regex(TIME, "اختر الوقت")),
    check_out: z.preprocess(str, z.string().regex(TIME, "اختر الوقت")),
    working_days: z.preprocess(list, z.array(z.string().regex(/^[0-6]$/)).min(1, "اختر يوماً واحداً على الأقل"))
      .transform((a) => [...new Set(a.map(Number))].sort()),
    min_nights: z.preprocess((v) => digits(v) || "1", z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 30, "الحد الأدنى بين 1 و30 ليلة")).transform(Number),
    periods: z.array(z.object({
      name: z.string().min(1, "أدخل اسم الفترة").max(40, "اسم الفترة طويل جداً"),
      start: z.string().regex(TIME, "اختر وقت بداية الفترة"),
      end: z.string().regex(TIME, "اختر وقت نهاية الفترة"),
      price: money(PRICE_MSG).refine((v) => v !== null, PRICE_MSG),
    })).max(6, "6 فترات كحد أقصى"),
  }).superRefine((d, ctx) => {
    if (d.booking_unit === "night" && d.base_price === null) ctx.addIssue({ code: "custom", path: ["base_price"], message: PRICE_MSG });
    if (d.booking_unit === "period" && d.periods.length === 0) ctx.addIssue({ code: "custom", path: ["periods"], message: "أضف فترة واحدة على الأقل" });
  }).transform((d) => ({
    bookingUnit: d.booking_unit, basePrice: d.base_price, weekendPrice: d.weekend_price, checkIn: d.check_in, checkOut: d.check_out,
    workingDays: d.working_days, minNights: d.min_nights, periods: d.periods.map((p) => ({ ...p, price: p.price as number })),
  }));
  return run(schema, { ...raw, periods: periodsRaw });
}

// Step 5 — policies
export type PoliciesData = { bookingMode: "instant" | "request"; cancellationPolicyId: string; licenseNumber: string };
export function parsePolicies(raw: Record<string, unknown>): Parsed<"booking_mode" | "cancellation_policy_id" | "license_number", PoliciesData> {
  const schema = z.object({
    booking_mode: z.preprocess((v) => str(v) || "request", z.enum(["instant", "request"])),
    cancellation_policy_id: z.preprocess(str, z.string().regex(UUID, "اختر سياسة الإلغاء")),
    license_number: z.preprocess(digits, z.string().min(1, "أدخل رقم ترخيص وزارة السياحة").max(50, "رقم الترخيص طويل جداً")),
  }).transform((d) => ({ bookingMode: d.booking_mode, cancellationPolicyId: d.cancellation_policy_id, licenseNumber: d.license_number }));
  return run(schema, raw);
}

// Step 6 — plan
export function parsePlan(raw: Record<string, unknown>): Parsed<"plan_id", { planId: string }> {
  return run(z.object({ plan_id: z.preprocess(str, z.string().regex(UUID, "اختر الخطة")) }).transform((d) => ({ planId: d.plan_id })), raw);
}

// Step 7 — bank account
/** ISO 13616 mod-97 check. */
export { ibanValid } from "@/lib/iban";
import { ibanValid } from "@/lib/iban";
export type BankData = { bankName: string; iban: string; beneficiaryName: string; nationalIdLast4: string };
export function parseBank(raw: Record<string, unknown>): Parsed<"bank_name" | "iban" | "beneficiary_name" | "national_id_last4", BankData> {
  const schema = z.object({
    bank_name: z.preprocess(trimmed, z.string().min(2, "أدخل اسم البنك").max(80, "اسم البنك طويل جداً")),
    iban: z.preprocess((v) => digits(v).replace(/[\s-]/g, "").toUpperCase(), z.string().refine(ibanValid, "رقم الآيبان غير صحيح")),
    beneficiary_name: z.preprocess(trimmed, z.string().min(2, "أدخل اسم المستفيد كما في البنك").max(120, "الاسم طويل جداً")),
    national_id_last4: z.preprocess(digits, z.string().regex(/^\d{4}$/, "أدخل آخر 4 أرقام من الهوية")),
  }).transform((d) => ({ bankName: d.bank_name, iban: d.iban, beneficiaryName: d.beneficiary_name, nationalIdLast4: d.national_id_last4 }));
  return run(schema, raw);
}
