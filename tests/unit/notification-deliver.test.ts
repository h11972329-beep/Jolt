vi.mock("server-only", () => ({}));
import { describe, expect, test, vi } from "vitest";
import { deliverRow, type DeliverDeps, type OutboxRow } from "@/lib/notifications/deliver.server";

const row = (over: Partial<OutboxRow>): OutboxRow => ({
  id: "n1", user_id: null, phone: null, email: null, type: "booking_confirmed", channel: "in_app",
  payload: { reference: "JLT-1", token: "tok" }, ...over,
});
const deps = (over: Partial<DeliverDeps> = {}): DeliverDeps & { log: ReturnType<typeof vi.fn> } => ({
  sendEmail: vi.fn(async () => "sent" as const),
  sendPush: vi.fn(async () => "ok" as const),
  pushSubscriptions: vi.fn(async () => []),
  deleteSubscription: vi.fn(async () => {}),
  guestEmail: vi.fn(async () => null),
  appUrl: "https://jolt.example",
  dev: false,
  log: vi.fn(),
  ...over,
}) as DeliverDeps & { log: ReturnType<typeof vi.fn> };

describe("deliverRow", () => {
  test("in-app is delivered and mirrored to each browser the user subscribed", async () => {
    const d = deps({ pushSubscriptions: vi.fn(async () => [{ id: "s1", endpoint: "https://p/1", p256dh: "k", auth: "a" }, { id: "s2", endpoint: "https://p/2", p256dh: "k", auth: "a" }]) });
    expect(await deliverRow(row({ user_id: "u1", type: "booking_request", payload: { reference: "JLT-7" } }), d)).toEqual({ status: "sent", error: null });
    expect(d.sendPush).toHaveBeenCalledTimes(2);
    const [, msg] = (d.sendPush as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(msg).toMatchObject({ title: "طلب حجز جديد", url: "/owner/bookings", type: "booking_request" });
    expect(msg.body).toContain("JLT-7");
  });

  test("a browser that unsubscribed (410/404) is forgotten; a push error never fails the in-app row", async () => {
    const d = deps({
      pushSubscriptions: vi.fn(async () => [{ id: "gone", endpoint: "https://p/g", p256dh: "k", auth: "a" }, { id: "bad", endpoint: "https://p/b", p256dh: "k", auth: "a" }]),
      sendPush: vi.fn(async (s) => { if (s.id === "gone") return "gone" as const; throw new Error("push service down"); }),
    });
    expect((await deliverRow(row({ user_id: "u1" }), d)).status).toBe("sent");
    expect(d.deleteSubscription).toHaveBeenCalledWith("gone");
    expect(d.deleteSubscription).toHaveBeenCalledTimes(1);
  });

  test("email goes to the row's address with the Arabic subject and RTL html", async () => {
    const d = deps();
    expect(await deliverRow(row({ channel: "email", email: "g@example.com", type: "otp", payload: { code: "482913" } }), d)).toEqual({ status: "sent", error: null });
    const [to, subject, html, text] = (d.sendEmail as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(to).toBe("g@example.com");
    expect(subject).toBe("رمز التحقق من Jolt");
    expect(html).toContain('dir="rtl"');
    expect(text).toContain("482913");
  });

  test("no email provider: skipped, and in development a skipped code is printed to the server log only", async () => {
    const d = deps({ sendEmail: vi.fn(async () => "skipped" as const), dev: true });
    expect(await deliverRow(row({ channel: "email", email: "g@example.com", type: "otp", payload: { code: "482913" } }), d))
      .toEqual({ status: "skipped", error: "لا يوجد مزود بريد" });
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("482913"));
    const prod = deps({ sendEmail: vi.fn(async () => "skipped" as const) });
    await deliverRow(row({ channel: "email", email: "g@example.com", type: "otp", payload: { code: "482913" } }), prod);
    expect(prod.log).not.toHaveBeenCalled();
  });

  test("an SMS reaches the guest by the email they verified, linked absolutely", async () => {
    const d = deps({ guestEmail: vi.fn(async () => "guest@example.com") });
    expect((await deliverRow(row({ channel: "sms", phone: "0551234567" }), d)).status).toBe("sent");
    expect(d.guestEmail).toHaveBeenCalledWith("0551234567", { reference: "JLT-1", token: "tok" });
    const [to, subject, html] = (d.sendEmail as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(to).toBe("guest@example.com");
    expect(subject).toBe("تم تأكيد حجزك");
    expect(html).toContain('href="https://jolt.example/t/tok"');
  });

  test("an SMS code is never redirected to an email (codes go only where they were asked for)", async () => {
    const d = deps({ guestEmail: vi.fn(async () => "guest@example.com") });
    expect(await deliverRow(row({ channel: "sms", phone: "0551234567", type: "otp", payload: { code: "1" } }), d)).toEqual({ status: "skipped", error: "لا يوجد مزود SMS" });
    expect(d.sendEmail).not.toHaveBeenCalled();
  });

  test("an SMS with no known email, and every WhatsApp, waits as skipped", async () => {
    expect(await deliverRow(row({ channel: "sms", phone: "0551234567" }), deps())).toEqual({ status: "skipped", error: "لا يوجد مزود SMS" });
    expect(await deliverRow(row({ channel: "whatsapp", phone: "0551234567" }), deps())).toEqual({ status: "skipped", error: "لا يوجد مزود واتساب" });
  });

  test("an adapter that throws fails only its row, with the reason kept", async () => {
    const d = deps({ sendEmail: vi.fn(async () => { throw new Error("resend 500"); }) });
    expect(await deliverRow(row({ channel: "email", email: "g@example.com" }), d)).toEqual({ status: "failed", error: "resend 500" });
  });

  test("an email row without an address fails instead of being sent nowhere", async () => {
    expect((await deliverRow(row({ channel: "email" }), deps())).status).toBe("failed");
  });
});

describe("processOutbox / deliverNow", () => {
  const io = (rows: OutboxRow[], over: Partial<DeliverDeps> = {}) => ({
    claim: vi.fn(async () => rows),
    claimOne: vi.fn(async (id: string) => rows.find((r) => r.id === id) ?? null),
    finish: vi.fn(async () => {}),
    deps: deps(over),
  });

  test("each claimed row is finished with its own outcome, a failing one does not stop the rest", async () => {
    const { processOutbox } = await import("@/lib/notifications/deliver.server");
    const o = io([row({ id: "a", user_id: "u" }), row({ id: "b", channel: "email", email: "x@example.com" }), row({ id: "c", channel: "whatsapp", phone: "0551234567" })],
      { sendEmail: vi.fn(async () => { throw new Error("boom"); }) });
    o.finish.mockImplementationOnce(async () => { throw new Error("db hiccup"); });
    expect(await processOutbox(10, o)).toEqual({ claimed: 3, sent: 1, skipped: 1, failed: 1 });
    expect(o.claim).toHaveBeenCalledWith(10);
    expect(o.finish).toHaveBeenCalledTimes(3);
    expect(o.finish).toHaveBeenCalledWith("b", { status: "failed", error: "boom" });
  });

  test("at most two messages are in flight at once (the email provider allows about two a second)", async () => {
    const { processOutbox } = await import("@/lib/notifications/deliver.server");
    let inFlight = 0, peak = 0;
    const slow = vi.fn(async () => { inFlight++; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 5)); inFlight--; return "sent" as const; });
    const o = io(Array.from({ length: 7 }, (_, i) => row({ id: `e${i}`, channel: "email", email: "x@example.com" })), { sendEmail: slow });
    expect((await processOutbox(10, o)).sent).toBe(7);
    expect(peak).toBe(2);
  });

  test("deliverNow sends one row, and returns null instead of throwing when the row is taken or the database fails", async () => {
    const { deliverNow } = await import("@/lib/notifications/deliver.server");
    const o = io([row({ id: "otp1", channel: "email", email: "g@example.com", type: "otp", payload: { code: "1" } })]);
    expect(await deliverNow("otp1", o)).toEqual({ status: "sent", error: null });
    expect(o.finish).toHaveBeenCalledWith("otp1", { status: "sent", error: null });
    expect(await deliverNow("missing", o)).toBeNull();
    const broken = io([]);
    broken.claimOne.mockRejectedValueOnce(new Error("down"));
    expect(await deliverNow("x", broken)).toBeNull();
  });
});
