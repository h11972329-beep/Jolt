import { expect, test, vi } from "vitest";
import { parseEnv } from "@/lib/env";
import { mailerFor, sendWith } from "@/lib/notifications/email";

const base = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" };

test("Gmail: an address and an app password; the sender is the Gmail address under Jolt's name", () => {
  const e = parseEnv({ ...base, GMAIL_USER: "jolt.app@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" });
  expect(mailerFor(e)).toEqual({ kind: "gmail", user: "jolt.app@gmail.com", pass: "abcdefghijklmnop", from: "Jolt <jolt.app@gmail.com>" });
  expect(() => parseEnv({ ...base, GMAIL_USER: "not-an-email", GMAIL_APP_PASSWORD: "abcdefghijklmnop" })).toThrow();
});

test("Resend wins when it is set up; nothing set up means no mailer", () => {
  expect(mailerFor(parseEnv(base))).toBeNull();
  expect(mailerFor(parseEnv({ ...base, GMAIL_USER: "jolt.app@gmail.com" }))).toBeNull();
  const both = parseEnv({ ...base, RESEND_API_KEY: "re_x", EMAIL_FROM: "Jolt <a@b.co>", GMAIL_USER: "jolt.app@gmail.com", GMAIL_APP_PASSWORD: "abcdefghijklmnop" });
  expect(mailerFor(both)?.kind).toBe("resend");
});

test("sending through Gmail hands the message to the SMTP transport", async () => {
  const sendMail = vi.fn(async () => ({ messageId: "1" }));
  const make = vi.fn(() => ({ sendMail }));
  const r = await sendWith({ kind: "gmail", user: "jolt.app@gmail.com", pass: "p", from: "Jolt <jolt.app@gmail.com>" },
    { to: "guest@example.com", subject: "رمز", html: "<p>1</p>", text: "1" }, { smtp: make, fetch: vi.fn() });
  expect(r).toBe("sent");
  expect(make).toHaveBeenCalledWith({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: "jolt.app@gmail.com", pass: "p" } });
  expect(sendMail).toHaveBeenCalledWith({ from: "Jolt <jolt.app@gmail.com>", to: "guest@example.com", subject: "رمز", html: "<p>1</p>", text: "1" });
  expect(await sendWith(null, { to: "a@b.co", subject: "s", html: "h", text: "t" }, { smtp: make, fetch: vi.fn() })).toBe("skipped");
});
