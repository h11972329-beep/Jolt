// Complaints, reviews, misleading-offer reports and Jolt's admin oversight of the partner marketplace (0047–0048).
// Plain data and schemas, so client components and server code can both use them.
import { z } from "zod";

export const COMPLAINT_KINDS = ["not_delivered", "damaged", "not_as_described", "payment", "other"] as const;
export type ComplaintKind = (typeof COMPLAINT_KINDS)[number];
export const COMPLAINT_KIND_LABEL: Record<ComplaintKind, string> = {
  not_delivered: "لم يصل الطلب", damaged: "وصل تالفاً", not_as_described: "مختلف عن الوصف", payment: "مشكلة في الدفع", other: "أخرى",
};
export const COMPLAINT_STATUSES = ["open", "in_review", "resolved", "rejected"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export const COMPLAINT_STATUS_LABEL: Record<ComplaintStatus, string> = {
  open: "مفتوحة", in_review: "قيد المراجعة", resolved: "تم الحل", rejected: "مرفوضة",
};
export const COMPLAINT_STATUS_TONE: Record<ComplaintStatus, "blue" | "amber" | "green" | "gray"> = {
  open: "amber", in_review: "blue", resolved: "green", rejected: "gray",
};
export const COMPLAINT_SIDE_LABEL: Record<"owner" | "supplier" | "admin", string> = { owner: "مالك الشاليه", supplier: "المورد", admin: "إدارة Jolt" };
export const REPORT_STATUS_LABEL: Record<"open" | "actioned" | "dismissed", string> = {
  open: "بانتظار المراجعة", actioned: "اتُّخذ إجراء", dismissed: "لا مخالفة",
};
export const PARTNER_LIST_KINDS = ["orders", "negotiations", "inquiries"] as const;
export type PartnerListKind = (typeof PARTNER_LIST_KINDS)[number];

type Raw = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => Number(v ?? 0);
const opt = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

export type ComplaintMessage = { side: "owner" | "supplier" | "admin"; body: string; at: string };
export type Complaint = {
  id: string; reference: string; orderId: string; orderReference: string; productName: string; orderStatus: string;
  side: "owner" | "supplier"; kind: ComplaintKind; description: string; status: ComplaintStatus; decisionNote: string | null;
  ownerName: string; supplierName: string; createdAt: string; updatedAt: string; role: "owner" | "supplier" | "admin" | null;
  open: boolean; messages: ComplaintMessage[];
};
export function toComplaint(raw: unknown): Complaint {
  const r = raw as Raw;
  const status = (s(r.status) ?? "open") as ComplaintStatus;
  return {
    id: str(r.id), reference: str(r.reference), orderId: str(r.order_id), orderReference: str(r.order_reference),
    productName: str(r.product_name), orderStatus: str(r.order_status), side: (s(r.side) ?? "owner") as Complaint["side"],
    kind: (s(r.kind) ?? "other") as ComplaintKind, description: str(r.description), status, decisionNote: s(r.decision_note),
    ownerName: str(r.owner_name), supplierName: str(r.supplier_name), createdAt: str(r.created_at), updatedAt: str(r.updated_at),
    role: (s(r.role) as Complaint["role"]) ?? null, open: status === "open" || status === "in_review",
    messages: ((r.messages as Raw[] | undefined) ?? []).map((m) => ({ side: str(m.side) as ComplaintMessage["side"], body: str(m.body), at: str(m.at) })),
  };
}

export type Review = { id: string; stars: number; comment: string | null; reply: string | null; createdAt: string; productName: string; hidden: boolean };
export function toReview(raw: unknown): Review {
  const r = raw as Raw;
  return { id: str(r.id), stars: num(r.stars), comment: s(r.comment), reply: s(r.reply), createdAt: str(r.created_at),
    productName: str(r.product_name), hidden: r.hidden === true };
}

export type Rating = { count: number; avg: number | null };
export const toRating = (raw: unknown): Rating => ({ count: num((raw as Raw | null)?.count), avg: opt((raw as Raw | null)?.avg) });
/** «4.3 من 5 · 12 تقييماً», or null below three visible reviews (the database withholds the average too). */
export function ratingText(r: Rating): string | null {
  return r.count >= 3 && r.avg !== null ? `${r.avg.toFixed(1)} من 5 · ${r.count} تقييماً` : null;
}

export type OfferReport = {
  id: string; productId: string; productName: string; supplierId: string; supplierName: string; reporterName: string; reason: string;
  status: "open" | "actioned" | "dismissed"; adminNote: string | null; createdAt: string;
  offers: { id: string; kind: string; value: number | null; adminFlag: boolean }[];
};
export function toReport(raw: unknown): OfferReport {
  const r = raw as Raw;
  return {
    id: str(r.id), productId: str(r.product_id), productName: str(r.product_name), supplierId: str(r.supplier_id),
    supplierName: str(r.supplier_name), reporterName: str(r.reporter_name), reason: str(r.reason),
    status: (s(r.status) ?? "open") as OfferReport["status"], adminNote: s(r.admin_note), createdAt: str(r.created_at),
    offers: ((r.offers as Raw[] | undefined) ?? []).map((o) => ({ id: str(o.id), kind: str(o.kind), value: opt(o.value), adminFlag: o.admin_flag === true })),
  };
}

export type Performance = {
  orders: number; completedPct: number | null; supplierCancelPct: number | null; replyMinutes: number | null; rating: Rating;
  complaintsOpen: number; complaintsTotal: number; reports: number;
};
export function toPerformance(raw: unknown): Performance {
  const r = raw as Raw;
  return { orders: num(r.orders), completedPct: opt(r.completed_pct), supplierCancelPct: opt(r.supplier_cancel_pct),
    replyMinutes: opt(r.median_first_reply_minutes), rating: toRating(r.rating), complaintsOpen: num(r.complaints_open),
    complaintsTotal: num(r.complaints_total), reports: num(r.reports) };
}

export type PartnerCounts = { openOrders: number; staleOrders: number; openNegotiations: number; openInquiries: number; openComplaints: number; openReports: number };
export function toCounts(raw: unknown): PartnerCounts {
  const r = (raw ?? {}) as Raw;
  return { openOrders: num(r.open_orders), staleOrders: num(r.stale_orders), openNegotiations: num(r.open_negotiations),
    openInquiries: num(r.open_inquiries), openComplaints: num(r.open_complaints), openReports: num(r.open_reports) };
}

export type PartnerListRow = {
  id: string; reference: string | null; productName: string; status: string; supplierId: string; supplierName: string; ownerName: string;
  city: string; createdAt: string; activityAt: string; total: number | null; quantity: number | null; stale: boolean; turn: string | null;
  lastPrice: number | null; messages: number | null;
};
export function toPartnerRow(raw: unknown): PartnerListRow {
  const r = raw as Raw;
  return {
    id: str(r.id), reference: s(r.reference), productName: str(r.product_name), status: str(r.status), supplierId: str(r.supplier_id),
    supplierName: str(r.supplier_name), ownerName: str(r.owner_name), city: str(r.city), createdAt: str(r.created_at),
    activityAt: str(r.status_changed_at ?? r.last_offer_at ?? r.last_message_at ?? r.created_at), total: opt(r.total), quantity: opt(r.quantity),
    stale: r.stale === true, turn: s(r.turn), lastPrice: opt(r.last_price), messages: opt(r.messages),
  };
}

export type City = { id: number; nameAr: string; nameEn: string; region: string | null; active: boolean; suppliers: number; orders: number };
export const toCity = (raw: unknown): City => {
  const r = raw as Raw;
  return { id: num(r.id), nameAr: str(r.name_ar), nameEn: str(r.name_en), region: s(r.region), active: r.active === true,
    suppliers: num(r.suppliers), orders: num(r.orders) };
};

export type District = { id: number; cityId: number; nameAr: string; active: boolean; chalets: number; providers: number };
export const toDistrict = (raw: unknown): District => {
  const r = raw as Raw;
  return { id: num(r.id), cityId: num(r.city_id), nameAr: str(r.name_ar), active: r.active === true, chalets: num(r.chalets), providers: num(r.providers) };
};

// Schemas: each refusal carries the database's own code, so the same Arabic text shows either way.
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const sized = (min: number, max: number, code: string) => z.unknown().optional().transform(text).refine((v) => v.length >= min && v.length <= max, code);
const flag = z.unknown().optional().transform((v) => v === true || v === "on" || v === "true");
const pct = z.unknown().optional().transform(text).refine((v) => v === "" || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 30), "COMMISSION_INVALID")
  .transform((v) => (v === "" ? 0 : Number(v)));

export const complaintSchema = z.object({
  kind: z.unknown().optional().refine((v) => (COMPLAINT_KINDS as readonly unknown[]).includes(v), "KIND_INVALID").transform((v) => v as ComplaintKind),
  description: sized(10, 2000, "COMPLAINT_TEXT_INVALID"),
});
export const messageSchema = z.object({ body: sized(1, 2000, "MESSAGE_INVALID") });
export const decisionSchema = z.object({
  status: z.enum(["in_review", "resolved", "rejected"]),
  note: z.unknown().optional().transform(text),
}).superRefine((v, ctx) => {
  if (v.status !== "in_review" && (v.note.length < 3 || v.note.length > 1000)) ctx.addIssue({ code: "custom", message: "DECISION_NOTE_REQUIRED", path: ["note"] });
}).transform((v) => ({ status: v.status, note: v.status === "in_review" ? null : v.note }));
export const reviewSchema = z.object({
  stars: z.unknown().optional().transform(text).refine((v) => /^[1-5]$/.test(v), "STARS_INVALID").transform(Number),
  comment: sized(0, 500, "NOTE_TOO_LONG").transform((v) => v || null),
});
export const replySchema = z.object({ body: sized(1, 500, "MESSAGE_INVALID") });
export const reportSchema = z.object({ reason: sized(10, 500, "REPORT_TEXT_INVALID") });
export const agreementSchema = z.object({ body: sized(50, 20000, "AGREEMENT_TEXT_INVALID") });
export const commissionSchema = z.object({
  enabled: flag,
  pct,
  overrides: z.array(z.object({
    category_id: z.unknown().transform(text).refine((v) => /^\d+$/.test(v), "COMMISSION_INVALID").transform(Number),
    pct: pct,
  })).max(100, "COMMISSION_INVALID"),
});
export const citySchema = z.object({
  id: z.unknown().optional().transform(text).refine((v) => v === "" || /^\d+$/.test(v), "NOT_FOUND").transform((v) => (v === "" ? null : Number(v))),
  name_ar: sized(2, 60, "CITY_NAME_INVALID"),
  name_en: sized(2, 60, "CITY_NAME_INVALID"),
  region: sized(0, 60, "CITY_NAME_INVALID").transform((v) => v || null),
  active: flag,
});

export const districtSchema = z.object({
  id: z.unknown().optional().transform(text).refine((v) => v === "" || /^\d+$/.test(v), "NOT_FOUND").transform((v) => (v === "" ? null : Number(v))),
  city: z.unknown().optional().transform(text).refine((v) => /^\d+$/.test(v), "NOT_FOUND").transform(Number),
  name_ar: sized(2, 60, "DISTRICT_NAME_INVALID"),
  active: flag,
});
