import { describe, expect, test } from "vitest";
import { parseEmailOnly, parseLogin, parseNewPassword, parseSignup } from "@/lib/auth/schemas";
import { normalizeSaudiMobile } from "@/lib/phone";

const PW_RULE = "كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي حرفاً ورقماً";
const good = { fullName: "سارة", phone: "0551234567", email: "sara@example.com", password: "abc12345" };

describe("parseSignup", () => {
  test("valid input", () => {
    expect(parseSignup(good)).toEqual({ ok: true, data: good });
  });
  test("short name", () => {
    const r = parseSignup({ ...good, fullName: "س" });
    expect(r).toEqual({ ok: false, errors: { fullName: "الاسم قصير جداً" } });
  });
  test("bad phone", () => {
    expect(parseSignup({ ...good, phone: "123" })).toEqual({ ok: false, errors: { phone: "رقم الجوال غير صحيح" } });
  });
  test("Arabic-digit phone normalizes", () => {
    const r = parseSignup({ ...good, phone: "٠٥٥١٢٣٤٥٦٧" });
    expect(r.ok && r.data.phone).toBe("0551234567");
  });
  test("bad email", () => {
    expect(parseSignup({ ...good, email: "x" })).toEqual({ ok: false, errors: { email: "البريد الإلكتروني غير صحيح" } });
  });
  test("email trimmed and lowercased", () => {
    const r = parseSignup({ ...good, email: "  Sara@Example.COM " });
    expect(r.ok && r.data.email).toBe("sara@example.com");
  });
  test.each(["abcdefgh", "12345678", "a1b2"])("weak password %j", (password) => {
    expect(parseSignup({ ...good, password })).toEqual({ ok: false, errors: { password: PW_RULE } });
  });
  test("empty submit gives an error per field", () => {
    const r = parseSignup({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["email", "fullName", "password", "phone"]);
  });
});

describe("other parsers", () => {
  test("parseLogin requires email and password", () => {
    expect(parseLogin({ email: " A@B.co ", password: "x" })).toEqual({ ok: true, data: { email: "a@b.co", password: "x" } });
    expect(parseLogin({ email: "a@b.co", password: "" })).toEqual({ ok: false, errors: { password: "أدخل كلمة المرور" } });
  });
  test("parseEmailOnly", () => {
    expect(parseEmailOnly({ email: "x" })).toEqual({ ok: false, errors: { email: "البريد الإلكتروني غير صحيح" } });
    expect(parseEmailOnly({ email: "a@b.co" })).toEqual({ ok: true, data: { email: "a@b.co" } });
  });
  test("parseNewPassword mismatch and rule", () => {
    expect(parseNewPassword({ password: "abc12345", confirm: "abc12346" })).toEqual({ ok: false, errors: { confirm: "كلمتا المرور غير متطابقتين" } });
    expect(parseNewPassword({ password: "abcdefgh", confirm: "abcdefgh" })).toEqual({ ok: false, errors: { password: PW_RULE } });
    expect(parseNewPassword({ password: "abc12345", confirm: "abc12345" })).toEqual({ ok: true, data: { password: "abc12345" } });
  });
  test("normalizeSaudiMobile lives in phone.ts", () => {
    expect(normalizeSaudiMobile("+966 55 123 4567")).toBe("0551234567");
  });
});
