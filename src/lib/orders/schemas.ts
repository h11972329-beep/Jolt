import { z } from "zod";
import { toLatinDigits } from "@/lib/digits";
import { run, str, type Parsed } from "@/lib/onboarding/schemas";
import { normalizeSaudiMobile } from "@/lib/phone";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const get = (fd: FormData, k: string) => toLatinDigits(str(fd.get(k)).trim());

export type OrderRequest = { serviceId: string; at: string; method: "cash" | "online"; notes: string | null };
type Field = "service_id" | "date" | "time" | "method" | "notes";

/** The service, when (Riyadh date + time, or «now»), payment method and notes. `at` is an ISO instant. */
export function parseOrderRequest(fd: FormData, now = Date.now()): Parsed<Field, OrderRequest> {
  const serviceId = get(fd, "service_id");
  if (!UUID.test(serviceId)) return { ok: false, errors: { service_id: "اختر خدمة" } };
  const time = get(fd, "time");
  let at: string;
  if (time === "now") {
    at = new Date(now).toISOString();
  } else {
    const date = get(fd, "date");
    if (!DATE.test(date)) return { ok: false, errors: { date: "اختر التاريخ" } };
    if (!TIME.test(time)) return { ok: false, errors: { time: "اختر الوقت" } };
    const t = Date.parse(`${date}T${time}:00+03:00`);
    if (Number.isNaN(t)) return { ok: false, errors: { date: "اختر التاريخ" } };
    if (t < now - 5 * 60e3) return { ok: false, errors: { time: "اختر وقتاً من الآن فصاعداً" } };
    at = new Date(t).toISOString();
  }
  const schema = z.object({
    method: z.enum(["cash", "online"], { error: "اختر طريقة الدفع" }),
    notes: z.string().trim().max(300, "الملاحظات 300 حرف كحد أقصى").transform((v) => v || null),
  });
  const rest = run<"method" | "notes", { method: "cash" | "online"; notes: string | null }>(schema, { method: get(fd, "method"), notes: str(fd.get("notes")) });
  if (!rest.ok) return rest;
  return { ok: true, data: { serviceId, at, ...rest.data } };
}

/** A chat message: 1–1000 characters after trimming. */
export function parseMessage(raw: string): { ok: true; body: string } | { ok: false; error: string } {
  const body = raw.trim();
  if (!body) return { ok: false, error: "اكتب رسالتك" };
  if (body.length > 1000) return { ok: false, error: "الرسالة 1000 حرف كحد أقصى" };
  return { ok: true, body };
}

export type Contact = { name: string; phone: string };

/** The QR guest's name (2–80) and Saudi mobile. */
export function parseContact(fd: FormData): Parsed<"name" | "phone", Contact> {
  const schema = z.object({
    name: z.string().trim().min(2, "اكتب اسمك").max(80, "اكتب اسمك"),
    phone: z.string().transform((v, ctx) => normalizeSaudiMobile(v) ?? (ctx.addIssue({ code: "custom", message: "رقم جوال سعودي يبدأ بـ 05" }), z.NEVER)),
  });
  return run(schema, { name: str(fd.get("name")), phone: str(fd.get("phone")) });
}

type FormField = Field | "name" | "email" | "phone" | "otp" | "form";
export type OrderState = { ok: boolean; message?: string; errors?: Partial<Record<FormField, string>> };
export type OrderOtpState = OrderState & { sentTo?: string; sentAt?: number };
