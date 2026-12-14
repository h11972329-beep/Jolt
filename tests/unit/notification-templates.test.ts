import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { emailHtml, GENERIC_TITLE, notificationText } from "@/lib/notifications/templates";

const dir = join(process.cwd(), "supabase/migrations");
const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
const literal = [...sql.matchAll(/'([a-z_]+)',\s*'(?:in_app|sms|email|push|whatsapp)'/g)].map((m) => m[1])
  .filter((t) => !["in_app", "push", "email", "sms", "whatsapp"].includes(t));
const dynamic = [
  ...["confirmed", "rejected", "cancelled", "expired"].map((s) => `booking_${s}`),
  ...["accepted", "rejected", "on_the_way", "arrived", "completed", "expired"].map((s) => `service_order_${s}`),
  ...["approve", "return", "suspend", "reinstate"].flatMap((d) => [`provider_${d}`, `property_${d}`]),
  "service_approved", "service_rejected", "bank_account_verified", "bank_account_rejected",
  "property_bookings_on", "property_bookings_off", "account_suspended", "account_reactivated",
  "subscription_ending", "subscription_expired", "subscription_confirmed", "subscription_rejected",
  ...["approve", "return", "suspend", "reinstate"].map((d) => `supplier_${d}`),
  "supplier_submitted", "product_submitted", "product_approved", "product_rejected", "product_suspended", "product_reinstated",
];
const payload = { reference: "JLT-123", token: "tok", code: "482913", amount: 150, reason: "مبلغ ناقص", name: "شاليه الريم", note: "أكمل الصور", subject: "تأخير", resolution: "تم الحل", respond_by: "2026-12-11T10:00:00Z" };

describe("notification templates", () => {
  test.each([...new Set([...literal, ...dynamic])])("%s has its own Arabic text", (type) => {
    const t = notificationText(type, payload);
    expect(t.title).not.toBe(GENERIC_TITLE);
    expect(t.title).toMatch(/[؀-ۿ]/);
    expect(t.body.length).toBeGreaterThan(5);
  });

  test("supplier notifications open the supplier and admin areas", () => {
    expect(notificationText("supplier_return", payload).href).toBe("/supplier/onboarding/review");
    expect(notificationText("supplier_approve", payload).href).toBe("/supplier");
    expect(notificationText("product_rejected", { ...payload, product_id: "p1" }).href).toBe("/supplier/products/p1");
    expect(notificationText("supplier_submitted", payload).href).toBe("/admin/suppliers");
    expect(notificationText("product_submitted", payload).href).toBe("/admin/suppliers/products");
    expect(notificationText("product_rejected", payload).body).toContain("أكمل الصور");
  });

  test("the migrations were actually scanned", () => {
    expect(literal).toEqual(expect.arrayContaining(["otp", "booking_request", "service_order_new", "complaint_resolved"]));
  });

  test("an unknown type falls back to a generic message", () => {
    expect(notificationText("something_new", {})).toEqual({ title: GENERIC_TITLE, body: "لديك تحديث جديد في Jolt.", href: null });
  });

  test("the code is in the OTP text, the reference and link in a guest's update", () => {
    expect(notificationText("otp", { code: "482913" }).body).toContain("482913");
    const b = notificationText("booking_confirmed", { reference: "JLT-9", token: "abc" });
    expect(b.body).toContain("JLT-9");
    expect(b.href).toBe("/t/abc");
    expect(notificationText("service_order_accepted", { reference: "SRV-1", token: "x" }).href).toBe("/o/x");
    expect(notificationText("booking_request", { reference: "JLT-1" }).href).toBe("/owner/bookings");
    expect(notificationText("service_order_new", { reference: "SRV-2" }).href).toBe("/provider/orders");
  });

  test("missing payload values never print undefined", () => {
    for (const type of [...new Set([...literal, ...dynamic])]) {
      const t = notificationText(type, {});
      expect(`${t.title} ${t.body}`).not.toMatch(/undefined|null|NaN/);
    }
  });

  test("email html is right-to-left, escapes payload text and links absolutely", () => {
    const html = emailHtml({ title: "عنوان", body: "<script>x</script> & ok", href: "/t/abc" }, "https://jolt.example");
    expect(html).toContain('dir="rtl"');
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt; &amp; ok");
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="https://jolt.example/t/abc"');
    expect(emailHtml({ title: "t", body: "b", href: null }, "https://jolt.example")).not.toContain("href=");
  });

  test("subscription notices link to the subscription page", () => {
    const titles: Record<string, string> = {
      subscription_ending: "اشتراكك ينتهي قريباً",
      subscription_expired: "انتهى اشتراكك",
      subscription_confirmed: "تم تفعيل اشتراكك",
      subscription_rejected: "لم نتمكن من تأكيد التحويل",
    };
    for (const [type, title] of Object.entries(titles)) {
      const t = notificationText(type, {});
      expect(t.title).toBe(title);
      expect(t.href).toBe("/owner/subscription");
    }
    const trial = notificationText("subscription_ending", { days_left: 3, trial: true }).body;
    expect(trial).toContain("التجريبية");
    expect(trial).toContain("3");
    expect(notificationText("subscription_ending", { days_left: 2, trial: false }).body).toContain("ينتهي اشتراكك بعد 2");
    expect(notificationText("subscription_confirmed", { plan: "بريميوم", period_end: "2027-01-26T10:00:00Z" }).body).toMatch(/بريميوم.*2027/);
    expect(notificationText("subscription_rejected", { reason: "المبلغ ناقص" }).body).toContain("المبلغ ناقص");
  });
});

test("inquiry notifications open the right conversation for each side", () => {
  expect(notificationText("inquiry_new", { inquiry_id: "i1", name: "جلسة", owner_name: "علي" }).href).toBe("/supplier/inbox/i1");
  expect(notificationText("inquiry_message", { inquiry_id: "i1", name: "جلسة", from: "supplier" }).href).toBe("/owner/partners/inquiries/i1");
  expect(notificationText("inquiry_message", { inquiry_id: "i1", name: "جلسة", from: "owner" }).href).toBe("/supplier/inbox/i1");
});
