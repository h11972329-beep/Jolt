import { z } from "zod";
import { toHalalas } from "@/lib/money";
import { normalizeSaudiMobile } from "@/lib/phone";
import { digits, run, str, type Parsed } from "@/lib/onboarding/schemas";

const trimmed = (v: unknown) => str(v).trim();
const len = (min: number, max: number, msg: string) => z.preprocess(trimmed, z.string().min(min, msg).max(max, msg));

/** Riyals → halalas for a fee: "" → 0; null when not a valid amount in 0–100000 SAR. */
export function feeHalalas(v: unknown): number | null {
  const raw = digits(v);
  if (raw === "") return 0;
  try {
    const h = toHalalas(raw);
    return h <= 10000000 ? h : null;
  } catch {
    return null;
  }
}

export type SupplierProfileData = {
  tradeName: string; legalName: string; crNumber: string; vatNumber: string | null; contactPhone: string; email: string;
  mainCityId: number; about: string;
};
type ProfileField = "trade_name" | "legal_name" | "cr_number" | "vat_number" | "contact_phone" | "email" | "city" | "about";

/** Mirrors the checks on public.suppliers (0038). */
export function parseSupplierProfile(raw: Record<string, unknown>): Parsed<ProfileField, SupplierProfileData> {
  const schema = z.object({
    trade_name: len(2, 80, "اكتب الاسم التجاري (2–80 حرفاً)"),
    legal_name: len(2, 120, "اكتب الاسم النظامي كما في السجل (2–120 حرفاً)"),
    cr_number: z.preprocess(digits, z.string().regex(/^\d{10}$/, "رقم السجل التجاري 10 أرقام")),
    vat_number: z.preprocess(digits, z.string().refine((v) => v === "" || /^3\d{13}3$/.test(v), "الرقم الضريبي 15 رقماً يبدأ وينتهي بالرقم 3")),
    contact_phone: z.preprocess((v) => normalizeSaudiMobile(str(v)) ?? "", z.string().min(1, "أدخل رقم جوال سعودي يبدأ بـ 05")),
    email: z.preprocess((v) => trimmed(v).toLowerCase(), z.string().email("أدخل بريداً إلكترونياً صحيحاً").max(254, "أدخل بريداً إلكترونياً صحيحاً")),
    city: z.preprocess(digits, z.string().regex(/^[1-9]\d*$/, "اختر المدينة الرئيسية")).transform(Number),
    about: len(20, 1000, "اكتب نبذة من 20 إلى 1000 حرف"),
  }).transform((d) => ({
    tradeName: d.trade_name, legalName: d.legal_name, crNumber: d.cr_number, vatNumber: d.vat_number === "" ? null : d.vat_number,
    contactPhone: d.contact_phone, email: d.email, mainCityId: d.city, about: d.about,
  }));
  return run(schema, raw);
}

export type ServiceArea = {
  cityId: number; deliveryAvailable: boolean; deliveryFee: number; installationAvailable: boolean; installationFee: number;
  leadDaysMin: number; leadDaysMax: number;
};

/** Checkboxes `city_<id>`; per city: `delivery_<id>`, `dfee_<id>`, `install_<id>`, `ifee_<id>` (riyals), `dmin_<id>`/`dmax_<id>` (days). */
export function parseServiceAreas(raw: Record<string, unknown>): Parsed<"areas", ServiceArea[]> {
  const fail = (m: string) => ({ ok: false as const, errors: { areas: m } });
  const ids = Object.keys(raw).map((k) => /^city_(\d+)$/.exec(k)?.[1]).filter((v): v is string => !!v && !!raw[`city_${v}`]);
  if (!ids.length) return fail("اختر مدينة واحدة على الأقل");
  const rows: ServiceArea[] = [];
  for (const c of ids.map(Number).sort((a, b) => a - b)) {
    const dmin = digits(raw[`dmin_${c}`]), dmax = digits(raw[`dmax_${c}`]);
    if (![dmin, dmax].every((d) => /^\d+$/.test(d) && Number(d) <= 180)) return fail("مدة التوصيل بالأيام بين 0 و180");
    if (Number(dmax) < Number(dmin)) return fail("مدة التوصيل «إلى» يجب ألا تقل عن «من»");
    const deliveryAvailable = !!raw[`delivery_${c}`], installationAvailable = !!raw[`install_${c}`];
    const deliveryFee = deliveryAvailable ? feeHalalas(raw[`dfee_${c}`]) : 0;
    const installationFee = installationAvailable ? feeHalalas(raw[`ifee_${c}`]) : 0;
    if (deliveryFee === null || installationFee === null) return fail("الرسوم بالريال بين 0 و100000");
    rows.push({ cityId: c, deliveryAvailable, deliveryFee, installationAvailable, installationFee, leadDaysMin: Number(dmin), leadDaysMax: Number(dmax) });
  }
  return { ok: true, data: rows };
}

export type SupplierTermsData = { warranty: string; saleTerms: string; returnPolicy: string };
export function parseSupplierTerms(raw: Record<string, unknown>): Parsed<"warranty" | "sale_terms" | "return_policy", SupplierTermsData> {
  const schema = z.object({
    warranty: len(2, 500, "اكتب الضمان، أو «بدون ضمان»"),
    sale_terms: len(10, 3000, "اكتب شروط البيع (10–3000 حرف)"),
    return_policy: len(10, 3000, "اكتب سياسة الاسترجاع والاستبدال (10–3000 حرف)"),
  }).transform((d) => ({ warranty: d.warranty, saleTerms: d.sale_terms, returnPolicy: d.return_policy }));
  return run(schema, raw);
}
