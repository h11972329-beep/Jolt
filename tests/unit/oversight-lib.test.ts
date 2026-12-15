import { expect, test } from "vitest";
import {
  COMPLAINT_KIND_LABEL, COMPLAINT_STATUS_LABEL, agreementSchema, citySchema, commissionSchema, complaintSchema, decisionSchema,
  messageSchema, ratingText, reportSchema, reviewSchema, toComplaint, toPerformance,
} from "@/lib/oversight/oversight";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { notificationText } from "@/lib/notifications/templates";
import { ADMIN_LINKS } from "@/lib/admin/links";

const issue = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? null : r.error!.issues[0].message);

test("complaint labels cover every kind and status", () => {
  expect(COMPLAINT_KIND_LABEL).toEqual({ not_delivered: "لم يصل الطلب", damaged: "وصل تالفاً", not_as_described: "مختلف عن الوصف",
    payment: "مشكلة في الدفع", other: "أخرى" });
  expect(COMPLAINT_STATUS_LABEL).toEqual({ open: "مفتوحة", in_review: "قيد المراجعة", resolved: "تم الحل", rejected: "مرفوضة" });
});

test("schemas refuse bad input with the database's own codes", () => {
  expect(issue(complaintSchema.safeParse({ kind: "damaged", description: "قصير" }))).toBe("COMPLAINT_TEXT_INVALID");
  expect(issue(complaintSchema.safeParse({ kind: "late", description: "وصلت قطعة مكسورة من الجلسة" }))).toBe("KIND_INVALID");
  expect(complaintSchema.parse({ kind: "damaged", description: "  وصلت قطعة مكسورة من الجلسة " }).description).toBe("وصلت قطعة مكسورة من الجلسة");
  expect(issue(messageSchema.safeParse({ body: "   " }))).toBe("MESSAGE_INVALID");
  expect(issue(decisionSchema.safeParse({ status: "resolved", note: "" }))).toBe("DECISION_NOTE_REQUIRED");
  expect(decisionSchema.parse({ status: "in_review" })).toEqual({ status: "in_review", note: null });
  expect(issue(reviewSchema.safeParse({ stars: "0" }))).toBe("STARS_INVALID");
  expect(reviewSchema.parse({ stars: "4", comment: "" })).toEqual({ stars: 4, comment: null });
  expect(issue(reviewSchema.safeParse({ stars: "5", comment: "أ".repeat(501) }))).toBe("NOTE_TOO_LONG");
  expect(issue(reportSchema.safeParse({ reason: "كذب" }))).toBe("REPORT_TEXT_INVALID");
  expect(issue(agreementSchema.safeParse({ body: "قصيرة" }))).toBe("AGREEMENT_TEXT_INVALID");
  expect(issue(commissionSchema.safeParse({ enabled: "on", pct: "31", overrides: [] }))).toBe("COMMISSION_INVALID");
  expect(commissionSchema.parse({ enabled: "on", pct: "2.5", overrides: [{ category_id: "3", pct: "1" }] }))
    .toEqual({ enabled: true, pct: 2.5, overrides: [{ category_id: 3, pct: 1 }] });
  expect(commissionSchema.parse({ pct: "", overrides: [] })).toEqual({ enabled: false, pct: 0, overrides: [] });
  expect(issue(citySchema.safeParse({ name_ar: "س", name_en: "Abha" }))).toBe("CITY_NAME_INVALID");
  expect(citySchema.parse({ id: "", name_ar: " أبها ", name_en: "Abha", region: "", active: "on" }))
    .toEqual({ id: null, name_ar: "أبها", name_en: "Abha", region: null, active: true });
});

test("new error codes read in Arabic", () => {
  expect(purchaseErrorMessage("COMPLAINT_OPEN")).toBe("لديك شكوى مفتوحة على هذا الطلب");
  expect(purchaseErrorMessage("ALREADY_REVIEWED")).toBe("قيّمت هذا الطلب من قبل");
  expect(purchaseErrorMessage("ALREADY_REPORTED")).toBe("أبلغت عن هذا المنتج من قبل");
  expect(purchaseErrorMessage("AGREEMENT_REQUIRED")).toBe("وافق على اتفاقية الموردين الحالية أولاً");
  expect(purchaseErrorMessage("CITY_EXISTS")).toBe("توجد مدينة بهذا الاسم");
  for (const code of ["COMPLAINT_TEXT_INVALID", "KIND_INVALID", "MESSAGE_INVALID", "STARS_INVALID", "ALREADY_REPLIED", "REPORT_TEXT_INVALID",
    "AGREEMENT_TEXT_INVALID", "AGREEMENT_OUTDATED", "COMMISSION_INVALID", "CITY_NAME_INVALID", "DECISION_NOTE_REQUIRED"]) {
    expect(purchaseErrorMessage(code), code).not.toBe(purchaseErrorMessage("nonsense"));
  }
});

test("notifications link each party to its own complaint page", () => {
  const p = { complaint_id: "k1", reference: "JC1000001", order_reference: "JP1000001", name: "جلسة", status: "open" };
  expect(notificationText("complaint_new", { ...p, to: "owner" }).href).toBe("/owner/partners/complaints/k1");
  expect(notificationText("complaint_new", { ...p, to: "supplier" }).href).toBe("/supplier/complaints/k1");
  expect(notificationText("complaint_new", { ...p, to: "admin" }).href).toBe("/admin/partners/complaints/k1");
  expect(notificationText("complaint_new", { ...p, to: "supplier" }).title).toContain("JC1000001");
  expect(notificationText("complaint_update", { ...p, status: "resolved", to: "owner" }).body).toContain("تم الحل");
  expect(notificationText("complaint_update", { ...p, status: "in_review", event: "message", to: "owner" }).body).toContain("رسالة جديدة");
  expect(notificationText("complaint_update", { ...p, status: "in_review", event: "message", to: "owner" }).body).not.toContain("قيد المراجعة");
  expect(notificationText("review_new", { order_id: "o1", stars: 4, name: "جلسة" })).toMatchObject({ href: "/supplier/orders/o1" });
  expect(notificationText("review_new", { order_id: "o1", stars: 4 }).body).toContain("4");
  expect(notificationText("agreement_published", { version: 2 }).href).toBe("/supplier/agreement");
  expect(notificationText("report_new", { name: "جلسة" }).href).toBe("/admin/partners/reports");
});

test("admin navigation has the partners and cities sections", () => {
  expect(ADMIN_LINKS).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "أسعار الشركاء", href: "/admin/partners" }),
    expect.objectContaining({ label: "المدن", href: "/admin/cities" }),
  ]));
});

test("ratings show only from three reviews", () => {
  expect(ratingText({ count: 2, avg: null })).toBeNull();
  expect(ratingText({ count: 12, avg: 4.3 })).toBe("4.3 من 5 · 12 تقييماً");
});

test("mappers turn RPC rows into view models", () => {
  const k = toComplaint({ id: "k1", reference: "JC1000001", order_id: "o1", order_reference: "JP1000001", product_name: "جلسة",
    order_status: "delivered", side: "owner", kind: "damaged", description: "وصلت قطعة مكسورة", status: "open", decision_note: null,
    owner_name: "علي", supplier_name: "مصنع", created_at: "2026-12-15T08:00:00Z", updated_at: "2026-12-15T08:00:00Z", role: "supplier",
    messages: [{ side: "owner", body: "وصلت قطعة مكسورة", at: "2026-12-15T08:00:00Z" }] });
  expect(k).toMatchObject({ id: "k1", orderId: "o1", side: "owner", role: "supplier", open: true, messages: [{ side: "owner" }] });
  expect(toComplaint({ id: "k2", status: "resolved" }).open).toBe(false);
  expect(toPerformance({ orders: 4, completed_pct: 75, supplier_cancel_pct: 0, median_first_reply_minutes: null,
    rating: { count: 1, avg: null }, complaints_open: 1, complaints_total: 2, reports: 0 }))
    .toMatchObject({ orders: 4, completedPct: 75, replyMinutes: null, rating: { count: 1, avg: null }, complaintsOpen: 1 });
});
