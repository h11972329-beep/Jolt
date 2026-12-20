// Arabic text for every notification the database queues. The same text feeds
// the in-app bell, Web Push, email and (once a provider exists) SMS.

import { STATUS_LABEL, type OrderStatus } from "@/lib/purchases/orders";
import { NEGOTIATION_STATUS_LABEL, type NegotiationStatus } from "@/lib/negotiations/negotiations";
import { COMPLAINT_STATUS_LABEL, type ComplaintStatus } from "@/lib/oversight/oversight";

export type NotificationText = { title: string; body: string; href: string | null };
type Payload = Record<string, unknown>;

export const GENERIC_TITLE = "إشعار جديد من Jolt";

const str = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const ref = (p: Payload) => (str(p.reference) ? ` رقم ${str(p.reference)}` : "");
const money = (v: unknown) => (Number.isFinite(Number(v)) && str(v) ? ` بمبلغ ${Number(v).toLocaleString("en-US")} ر.س` : "");
const extra = (label: string, v: unknown) => (str(v) ? ` ${label}: ${str(v)}` : "");
const named = (p: Payload) => (str(p.name) ? ` «${str(p.name)}»` : "");
const tracking = (p: Payload) => (str(p.token) ? `/t/${encodeURIComponent(str(p.token))}` : null);
const orderTracking = (p: Payload) => (str(p.token) ? `/o/${encodeURIComponent(str(p.token))}` : null);

type Template = (p: Payload) => NotificationText;
const owner = (title: string, body: (p: Payload) => string): Template => (p) => ({ title, body: body(p), href: "/owner/bookings" });
const guest = (title: string, body: (p: Payload) => string): Template => (p) => ({ title, body: body(p), href: tracking(p) });
const orderGuest = (title: string, body: (p: Payload) => string): Template => (p) => ({ title, body: body(p), href: orderTracking(p) });
const provider = (title: string, body: (p: Payload) => string, href = "/provider/orders"): Template => (p) => ({ title, body: body(p), href });
const sub = (title: string, body: (p: Payload) => string): Template => (p) => ({ title, body: body(p), href: "/owner/subscription" });
const day = (v: unknown): string => {
  const d = new Date(str(v));
  return str(v) && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : "";
};
const complaintHref = (p: Payload) => {
  const base = str(p.to) === "supplier" ? "/supplier/complaints" : str(p.to) === "admin" ? "/admin/partners/complaints" : "/owner/partners/complaints";
  return str(p.complaint_id) ? `${base}/${encodeURIComponent(str(p.complaint_id))}` : base;
};
const productHref = (p: Payload) => (str(p.product_id) ? `/supplier/products/${encodeURIComponent(str(p.product_id))}` : "/supplier/products");
const plain = (title: string, body: (p: Payload) => string, href: string | null = null): Template => (p) => ({ title, body: body(p), href });

const TEMPLATES: Record<string, Template> = {
  otp: (p) => ({ title: "رمز التحقق من Jolt", body: `رمز التحقق الخاص بك: ${str(p.code) || "—"}. صالح لمدة 10 دقائق، لا تشاركه مع أحد.`, href: null }),

  // Owner
  booking_request: owner("طلب حجز جديد", (p) => `وصلك طلب حجز جديد${ref(p)}. راجعه وردّ عليه.`),
  booking_paid: owner("حجز مدفوع", (p) => `تم دفع الحجز${ref(p)}.`),
  booking_transfer_received: owner("تحويل بنكي بانتظار تأكيدك", (p) => `أرسل الضيف${extra("", p.guest_name)} إيصال تحويل للحجز${ref(p)}. تحقق من وصول المبلغ وأكّد.`),
  booking_owner_reminder: owner("تذكير: حجز بانتظار ردك", (p) => `الحجز${ref(p)} ما زال بانتظار ردك قبل انتهاء المهلة.`),
  booking_payment_confirmed: owner("تم تأكيد الدفع", (p) => `تم تأكيد دفع الحجز${ref(p)}.`),
  booking_auto_confirmed: owner("تم تأكيد حجز تلقائياً", (p) => `تم تأكيد الحجز${ref(p)} تلقائياً.`),
  booking_cancelled_by_guest: owner("ألغى الضيف حجزه", (p) => `ألغى الضيف الحجز${ref(p)}.`),
  booking_cancelled_underpaid: owner("أُلغي حجز لنقص المبلغ", (p) => `أُلغي الحجز${ref(p)} لأن المبلغ المحوّل أقل من المطلوب.`),

  // Guest (stays)
  booking_received: guest("استلمنا طلب حجزك", (p) => `استلمنا طلب حجزك${ref(p)} وهو بانتظار رد المالك.`),
  booking_confirmed: guest("تم تأكيد حجزك", (p) => `تم تأكيد حجزك${ref(p)}. نتمنى لك إقامة سعيدة.`),
  booking_rejected: guest("تعذّر قبول حجزك", (p) => `اعتذر المالك عن قبول الحجز${ref(p)}.${extra("السبب", p.reason)}`),
  booking_cancelled: guest("تم إلغاء الحجز", (p) => `تم إلغاء الحجز${ref(p)}.${extra("السبب", p.reason)}`),
  booking_expired: guest("انتهت مهلة الحجز", (p) => `انتهت مهلة الحجز${ref(p)} دون إتمامه.`),
  booking_payment_rejected: guest("لم يتم تأكيد التحويل", (p) => `لم يتمكن المالك من تأكيد تحويل الحجز${ref(p)}.${extra("السبب", p.reason)}`),
  refund_sent: guest("تم إرسال المبلغ المسترد", (p) => `أُرسل المبلغ المسترد${money(p.amount)} للحجز${ref(p)}.`),
  refund_iban_needed: guest("نحتاج رقم الآيبان", (p) => `لإرجاع مبلغ الحجز${ref(p)} أدخل رقم الآيبان من صفحة الحجز.`),

  // Guest (service orders)
  service_order_received: orderGuest("استلمنا طلبك", (p) => `استلمنا طلب الخدمة${ref(p)} وهو بانتظار مقدّم الخدمة.`),
  service_order_accepted: orderGuest("تم قبول طلبك", (p) => `قبل مقدّم الخدمة طلبك${ref(p)}.`),
  service_order_rejected: orderGuest("تعذّر قبول طلبك", (p) => `اعتذر مقدّم الخدمة عن الطلب${ref(p)}.`),
  service_order_on_the_way: orderGuest("مقدّم الخدمة في الطريق", (p) => `مقدّم الخدمة في طريقه إليك للطلب${ref(p)}.`),
  service_order_arrived: orderGuest("وصل مقدّم الخدمة", (p) => `وصل مقدّم الخدمة للطلب${ref(p)}.`),

  // Provider (and the guest, by SMS, for the shared ones)
  service_deposit_refunded: orderGuest("أعادت Jolt العربون", (p) => `أعادت Jolt عربون طلب الخدمة${ref(p)} إليك.`),
  service_deposit_released: provider("حُوّل لك العربون", (p) => `حوّلت Jolt عربون الطلب${ref(p)}${money(Number(p.amount) / 100)} إليك.`),
  service_order_new: provider("طلب خدمة جديد", (p) => `وصلك طلب خدمة جديد${ref(p)}. ردّ عليه بسرعة.`),
  service_order_completed: (p) => ({ title: "اكتمل الطلب", body: `اكتمل طلب الخدمة${ref(p)}.`, href: orderTracking(p) ?? "/provider/orders" }),
  service_order_auto_completed: provider("اكتمل طلب تلقائياً", (p) => `اكتمل الطلب${ref(p)} تلقائياً.`),
  service_order_expired: (p) => ({ title: "انتهت مهلة الطلب", body: `انتهت مهلة الرد على الطلب${ref(p)}.`, href: orderTracking(p) ?? "/provider/orders" }),
  provider_approve: provider("تم اعتماد حسابك", () => "تم اعتماد حسابك كمقدّم خدمة في Jolt.", "/provider"),
  provider_return: provider("حسابك يحتاج تعديلات", (p) => `أعدنا طلب انضمامك للتعديل.${extra("الملاحظة", p.note)}`, "/provider/onboarding"),
  provider_suspend: provider("تم إيقاف حسابك كمقدّم خدمة", (p) => `تم إيقاف حسابك مؤقتاً.${extra("السبب", p.note)}`, "/provider"),
  provider_reinstate: provider("أُعيد تفعيل حسابك", () => "أُعيد تفعيل حسابك كمقدّم خدمة.", "/provider"),
  service_approved: provider("تم اعتماد خدمتك", (p) => `تم اعتماد الخدمة${named(p)} وأصبحت ظاهرة للضيوف.`, "/provider/services"),
  service_rejected: provider("لم تُعتمد خدمتك", (p) => `لم تُعتمد الخدمة${named(p)}.${extra("الملاحظة", p.note)}`, "/provider/services"),

  // Supplier (Jolt Partner Pricing)
  supplier_approve: plain("تم اعتماد متجرك", (p) => `تم اعتماد متجر${named(p)} في أسعار شركاء Jolt. يمكنك نشر منتجاتك الآن.`, "/supplier"),
  supplier_return: plain("متجرك يحتاج تعديلات", (p) => `أعاد فريق Jolt متجرك للتعديل.${extra("الملاحظة", p.note)}`, "/supplier/onboarding/review"),
  supplier_suspend: plain("تم إيقاف متجرك", (p) => `تم إيقاف متجرك مؤقتاً ولن تظهر منتجاتك.${extra("السبب", p.note)}`, "/supplier"),
  supplier_reinstate: plain("أُعيد تفعيل متجرك", () => "أُعيد تفعيل متجرك وعادت منتجاتك المنشورة للظهور.", "/supplier"),
  product_approved: (p) => ({ title: "تم نشر منتجك", body: `اعتمد فريق Jolt المنتج${named(p)} وأصبح منشوراً.`, href: productHref(p) }),
  product_rejected: (p) => ({ title: "منتجك يحتاج تعديلات", body: `لم يُعتمد المنتج${named(p)}.${extra("الملاحظة", p.note)}`, href: productHref(p) }),
  product_suspended: (p) => ({ title: "تم إيقاف منتجك", body: `أوقف فريق Jolt المنتج${named(p)}.${extra("السبب", p.note)}`, href: productHref(p) }),
  order_new: (p) => ({ title: "طلب شراء جديد", body: `${str(p.owner_name) || "مالك شاليه"} طلب${named(p)}${ref(p)}. راجعه وأكّده.`,
    href: str(p.order_id) ? `/supplier/orders/${encodeURIComponent(str(p.order_id))}` : "/supplier/orders" }),
  order_update: (p) => {
    const toOwner = str(p.to) !== "supplier";
    const base = toOwner ? "/owner/partners/orders" : "/supplier/orders";
    const status = STATUS_LABEL[str(p.status) as OrderStatus];
    return { title: toOwner ? "تحديث على طلبك" : "تحديث على طلب شراء", body: `الطلب${ref(p)}${named(p)}${status ? `: ${status}` : " تغيّر"}.`,
      href: str(p.order_id) ? `${base}/${encodeURIComponent(str(p.order_id))}` : base };
  },
  negotiation_new: (p) => ({ title: `تفاوض جديد على${str(p.name) ? ` ${str(p.name)}` : " منتجك"}`,
    body: `${str(p.owner_name) || "مالك شاليه"} أرسل عرض سعر${ref(p)}. ردّ عليه خلال 72 ساعة.`,
    href: str(p.negotiation_id) ? `/supplier/negotiations/${encodeURIComponent(str(p.negotiation_id))}` : "/supplier/negotiations" }),
  negotiation_update: (p) => {
    const base = str(p.to) === "supplier" ? "/supplier/negotiations" : "/owner/partners/negotiations";
    const status = NEGOTIATION_STATUS_LABEL[str(p.status) as NegotiationStatus];
    return { title: `تحديث على التفاوض${str(p.reference) ? ` ${str(p.reference)}` : ""}`,
      body: `التفاوض على${named(p) || " المنتج"}${status ? `: ${status}` : " تغيّر"}.`,
      href: str(p.negotiation_id) ? `${base}/${encodeURIComponent(str(p.negotiation_id))}` : base };
  },
  complaint_new: (p) => ({ title: `شكوى جديدة${str(p.reference) ? ` ${str(p.reference)}` : ""}`,
    body: `قُدّمت شكوى على الطلب${str(p.order_reference) ? ` ${str(p.order_reference)}` : ""}${named(p)}.`, href: complaintHref(p) }),
  complaint_update: (p) => {
    const status = COMPLAINT_STATUS_LABEL[str(p.status) as ComplaintStatus];
    return { title: `تحديث على الشكوى${str(p.reference) ? ` ${str(p.reference)}` : ""}`,
      body: `الشكوى على الطلب${str(p.order_reference) ? ` ${str(p.order_reference)}` : ""}${str(p.event) === "message" || !status ? " فيها رسالة جديدة" : `: ${status}`}.`,
      href: complaintHref(p) };
  },
  review_new: (p) => ({ title: "تقييم جديد", body: `قيّم مالك شاليه طلب${named(p) || "اً"}${str(p.stars) ? ` بـ ${str(p.stars)} من 5` : ""}.`,
    href: str(p.order_id) ? `/supplier/orders/${encodeURIComponent(str(p.order_id))}` : "/supplier/orders" }),
  agreement_published: () => ({ title: "اتفاقية الموردين محدّثة", body: "راجع اتفاقية موردي Jolt الجديدة ووافق عليها لتواصل نشر المنتجات وتأكيد الطلبات.",
    href: "/supplier/agreement" }),
  report_new: (p) => ({ title: "بلاغ عن عرض مضلل", body: `أبلغ مالك شاليه عن عرض${named(p) || " منتج"}.`, href: "/admin/partners/reports" }),
  payout_review: (p) => ({ title: "بيانات دفع للمراجعة", body: `أرسل${named(p) || " مورد"} بيانات دفع جديدة للمراجعة.`, href: "/admin/suppliers/payouts" }),
  payout_reviewed: (p) => str(p.decision) === "approve"
    ? { title: "اعتُمدت بيانات الدفع", body: "اعتمدت Jolt بيانات الدفع، وتظهر للعملاء في الطلبات الجديدة.", href: "/supplier/settings#payments" }
    : { title: "أُعيدت بيانات الدفع", body: `أعادت Jolt بيانات الدفع للتعديل.${extra("السبب", p.note)}`, href: "/supplier/settings#payments" },
  inquiry_new: (p) => ({ title: "استفسار جديد عن منتجك", body: `${str(p.owner_name) || "مالك شاليه"} يستفسر عن${named(p)}.`,
    href: str(p.inquiry_id) ? `/supplier/inbox/${encodeURIComponent(str(p.inquiry_id))}` : "/supplier/inbox" }),
  inquiry_message: (p) => {
    const toOwner = str(p.from) === "supplier";
    const base = toOwner ? "/owner/partners/inquiries" : "/supplier/inbox";
    return { title: toOwner ? "رد جديد من المورد" : "رسالة جديدة من مالك شاليه", body: `رسالة جديدة في الاستفسار عن${named(p)}.`,
      href: str(p.inquiry_id) ? `${base}/${encodeURIComponent(str(p.inquiry_id))}` : base };
  },
  product_reinstated: (p) => ({ title: "أُعيد نشر منتجك", body: `أُعيد نشر المنتج${named(p)}.`, href: productHref(p) }),

  // Admin
  supplier_submitted: plain("مورد بانتظار المراجعة", (p) => `أرسل المورد${named(p)} متجره للمراجعة.`, "/admin/suppliers"),
  product_submitted: plain("منتج بانتظار المراجعة", (p) => `أرسل مورد المنتج${named(p)} للنشر.`, "/admin/suppliers/products"),
  provider_submitted: plain("مقدّم خدمة بانتظار المراجعة", () => "أرسل مقدّم خدمة طلب انضمامه للمراجعة.", "/admin/providers"),

  // Owner property
  property_approve: plain("تم اعتماد شاليهك", (p) => `تم اعتماد${named(p) || " شاليهك"} وأصبح ظاهراً للضيوف.`, "/owner/property"),
  property_return: plain("شاليهك يحتاج تعديلات", (p) => `أعدنا${named(p) || " شاليهك"} للتعديل.${extra("الملاحظة", p.note)}`, "/owner/property"),
  property_suspend: plain("تم إيقاف شاليهك", (p) => `تم إيقاف${named(p) || " شاليهك"} مؤقتاً.${extra("السبب", p.note)}`, "/owner/property"),
  property_reinstate: plain("أُعيد تفعيل شاليهك", (p) => `أُعيد تفعيل${named(p) || " شاليهك"}.`, "/owner/property"),
  property_bookings_on: plain("تم تفعيل الحجوزات", (p) => `أصبح بإمكان الضيوف الحجز في${named(p) || " شاليهك"}.`, "/owner/bookings"),
  property_bookings_off: plain("تم إيقاف الحجوزات", (p) => `أُوقفت الحجوزات الجديدة في${named(p) || " شاليهك"}.`, "/owner/bookings"),

  // Everyone with an account
  payout_sent: plain("تم تحويل مستحقاتك", (p) => `حوّلنا لك مستحقاتك${money(p.amount)}.`),
  bank_account_verified: plain("تم توثيق حسابك البنكي", () => "تم توثيق حسابك البنكي وستصلك المستحقات عليه."),
  bank_account_rejected: plain("لم يُوثّق حسابك البنكي", () => "لم نتمكن من توثيق حسابك البنكي. راجع البيانات وأعد إدخالها."),
  account_suspended: plain("تم إيقاف حسابك", (p) => `تم إيقاف حسابك في Jolt.${extra("السبب", p.note)}`),
  account_reactivated: plain("أُعيد تفعيل حسابك", () => "أُعيد تفعيل حسابك في Jolt."),

  // Owner subscription
  subscription_ending: sub("اشتراكك ينتهي قريباً", (p) => {
    const days = str(p.days_left) ? ` بعد ${str(p.days_left)} أيام` : " قريباً";
    return `${p.trial === true ? `تنتهي فترتك التجريبية${days}.` : `ينتهي اشتراكك${days}.`} جدّد الآن لتبقى خدماتك مفعّلة.`;
  }),
  subscription_expired: sub("انتهى اشتراكك", () => "توقفت الخدمات الإضافية في شاليهاتك. الحجوزات تعمل كالمعتاد. فعّل اشتراكك لإعادتها."),
  subscription_confirmed: sub("تم تفعيل اشتراكك", (p) =>
    `اشتراكك${str(p.plan) ? ` في باقة ${str(p.plan)}` : ""} فعّال${day(p.period_end) ? ` حتى ${day(p.period_end)}` : ""}.`),
  subscription_rejected: sub("لم نتمكن من تأكيد التحويل", (p) =>
    `${str(p.reason) ? `السبب: ${str(p.reason)}. ` : ""}ارفع إيصالاً صحيحاً من صفحة اشتراكي.`),
  deposit_receipt: owner("حجز مؤكد بتحويل لحسابك", (p) => `${p.replaced === true ? "استبدل الضيف إيصال تحويل" : "تأكد تلقائياً"} الحجز${ref(p)}${p.replaced === true ? "" : " برفع الضيف إيصال التحويل"}. تحقّق من وصول المبلغ إلى حسابك، وإن لم يصل راسل الضيف أو ألغِ الحجز.`),
  platform_message: (p) => ({ title: str(p.title) || "رسالة من Jolt", body: str(p.body) || "لديك رسالة جديدة من إدارة Jolt.", href: null }),
  complaint_resolved: plain("تم حل شكواك", (p) => `تمت معالجة شكواك${str(p.subject) ? ` «${str(p.subject)}»` : ""}.${extra("الرد", p.resolution)}`),
};

export function notificationText(type: string, payload: Payload): NotificationText {
  const t = Object.hasOwn(TEMPLATES, type) ? TEMPLATES[type] : null;
  return t ? t(payload ?? {}) : { title: GENERIC_TITLE, body: "لديك تحديث جديد في Jolt.", href: null };
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function emailHtml(t: NotificationText, appUrl: string): string {
  const link = t.href ? `${appUrl.replace(/\/$/, "")}${t.href}` : null;
  const button = link
    ? `<p style="margin:24px 0"><a href="${escape(link)}" style="background:#0f766e;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">فتح في Jolt</a></p>`
    : "";
  return `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#f5f5f4;font-family:Tahoma,Arial,sans-serif">
<div dir="rtl" style="max-width:520px;margin:24px auto;background:#fff;border-radius:12px;padding:24px;text-align:right;color:#1c1917">
<h1 style="font-size:20px;margin:0 0 12px">${escape(t.title)}</h1>
<p style="font-size:16px;line-height:1.7;margin:0">${escape(t.body)}</p>${button}
<p style="font-size:12px;color:#78716c;margin-top:24px">Jolt</p></div></body></html>`;
}
