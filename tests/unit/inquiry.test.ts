import { describe, expect, test } from "vitest";
import { parseInquiry } from "@/lib/inquiry";

const ok = { name: "سارة", phone: "0551234567", email: "", message: "أرغب بمعرفة المزيد", website: "" };

describe("inquiry validation", () => {
  test("whitespace name is rejected", () => {
    expect(parseInquiry({ ...ok, name: "   " })).toMatchObject({ ok: false, errors: { name: "الاسم مطلوب" } });
  });

  test("message over 4000 chars is rejected", () => {
    expect(parseInquiry({ ...ok, message: "أ".repeat(4001) })).toMatchObject({ ok: false, errors: { message: "الرسالة طويلة جداً" } });
  });

  test("empty message is rejected", () => {
    expect(parseInquiry({ ...ok, message: " \n " })).toMatchObject({ ok: false, errors: { message: "اكتب رسالتك" } });
  });

  test("invalid phone is rejected", () => {
    expect(parseInquiry({ ...ok, phone: "12345" })).toMatchObject({ ok: false, errors: { phone: "رقم الجوال غير صحيح" } });
  });

  test("invalid email is rejected", () => {
    expect(parseInquiry({ ...ok, email: "not-an-email" })).toMatchObject({ ok: false, errors: { email: "البريد الإلكتروني غير صحيح" } });
  });

  test("phone or email is required", () => {
    expect(parseInquiry({ ...ok, phone: "", email: "" })).toMatchObject({
      ok: false,
      errors: { form: "أدخل رقم الجوال أو البريد الإلكتروني" },
    });
  });

  test("valid input normalizes phone to 05xxxxxxxx", () => {
    expect(parseInquiry({ ...ok, phone: "+966 55 123 4567" })).toEqual({
      ok: true,
      data: { name: "سارة", phone: "0551234567", email: null, message: "أرغب بمعرفة المزيد" },
    });
  });

  test("Arabic-Indic and Persian digits are accepted", () => {
    expect(parseInquiry({ ...ok, phone: "٠٥٥١٢٣٤٥٦٧" })).toMatchObject({ ok: true, data: { phone: "0551234567" } });
    expect(parseInquiry({ ...ok, phone: "۰۵۵۱۲۳۴۵۶۷" })).toMatchObject({ ok: true, data: { phone: "0551234567" } });
  });

  test("email-only inquiry is valid", () => {
    const r = parseInquiry({ ...ok, phone: "", email: " A@B.co " });
    expect(r).toEqual({ ok: true, data: { name: "سارة", phone: null, email: "a@b.co", message: "أرغب بمعرفة المزيد" } });
  });

  test("filled honeypot is flagged as spam", () => {
    expect(parseInquiry({ ...ok, website: "http://spam" })).toEqual({ ok: true, spam: true });
  });
});
