vi.mock("server-only", () => ({}));
import { beforeEach, describe, expect, test, vi } from "vitest";

const deliverNow = vi.fn();
vi.mock("@/lib/notifications/deliver.server", () => ({ deliverNow: (...a: unknown[]) => deliverNow(...a) }));
const { maskEmail, parseGuestEmail } = await import("@/lib/notifications/guest-email");
const { sendGuestCode } = await import("@/lib/notifications/guest-otp.server");

describe("guest email", () => {
  test("is trimmed and lower-cased, and rejected when malformed or too long", () => {
    expect(parseGuestEmail("  Sara.Ali@Example.COM ")).toBe("sara.ali@example.com");
    for (const bad of ["", "sara", "sara@", "@example.com", "sara@example", "sa ra@example.com", `${"a".repeat(250)}@example.com`]) {
      expect(parseGuestEmail(bad)).toBeNull();
    }
  });

  test("is masked when shown back", () => {
    expect(maskEmail("sara.ali@example.com")).toBe("s•••@example.com");
    expect(maskEmail("a@x.co")).toBe("a•••@x.co");
  });
});

describe("sendGuestCode", () => {
  const sb = (result: { data: unknown; error: { message: string } | null }) => ({ rpc: vi.fn(async () => result) });
  beforeEach(() => { deliverNow.mockReset(); vi.unstubAllEnvs(); });

  test("asks the database for a code for this email and phone, then sends it at once", async () => {
    const client = sb({ data: "n-1", error: null });
    deliverNow.mockResolvedValue({ status: "sent", error: null });
    expect(await sendGuestCode(client as never, "sara@example.com", "0551234567", "203.0.113.7")).toEqual({ ok: true, sentTo: "s•••@example.com" });
    expect(client.rpc).toHaveBeenCalledWith("request_email_otp", { p_email: "sara@example.com", p_phone: "0551234567", p_ip: "203.0.113.7" });
    expect(deliverNow).toHaveBeenCalledWith("n-1");
  });

  test("database refusals come back as Arabic messages", async () => {
    expect(await sendGuestCode(sb({ data: null, error: { message: "OTP_RATE_LIMIT" } }) as never, "s@example.com", "0551234567", null))
      .toEqual({ ok: false, message: "طلبت رموزاً كثيرة، حاول بعد 15 دقيقة" });
    expect(await sendGuestCode(sb({ data: null, error: { message: "EMAIL_INVALID" } }) as never, "s@example.com", "0551234567", null))
      .toEqual({ ok: false, message: "اكتب بريداً إلكترونياً صحيحاً" });
  });

  test("a code the provider refused, or one that cannot be sent in production, is reported instead of waited for", async () => {
    deliverNow.mockResolvedValueOnce({ status: "failed", error: "email provider 422" });
    expect(await sendGuestCode(sb({ data: "n", error: null }) as never, "s@example.com", "0551234567", null))
      .toEqual({ ok: false, message: "تعذّر إرسال الرمز إلى بريدك، تأكد منه وحاول مجدداً" });
    vi.stubEnv("APP_ENV", "production");
    deliverNow.mockResolvedValueOnce({ status: "skipped", error: "لا يوجد مزود بريد" });
    expect(await sendGuestCode(sb({ data: "n", error: null }) as never, "s@example.com", "0551234567", null))
      .toEqual({ ok: false, message: "إرسال الرموز غير متاح الآن، حاول لاحقاً" });
  });

  test("in development a skipped code still lets the form go on (the code is in the server log), and a busy sender leaves it to the scheduler", async () => {
    vi.stubEnv("APP_ENV", "development");
    deliverNow.mockResolvedValueOnce({ status: "skipped", error: "لا يوجد مزود بريد" });
    expect((await sendGuestCode(sb({ data: "n", error: null }) as never, "s@example.com", "0551234567", null)).ok).toBe(true);
    deliverNow.mockResolvedValueOnce(null);
    expect((await sendGuestCode(sb({ data: "n", error: null }) as never, "s@example.com", "0551234567", null)).ok).toBe(true);
  });
});

describe("clientIp", () => {
  test("takes the first forwarded address, then the real-ip header, else nothing", async () => {
    const { clientIp } = await import("@/lib/notifications/guest-otp.server");
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBeNull();
  });
});
