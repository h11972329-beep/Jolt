import "server-only";
import { emailHtml, notificationText } from "@/lib/notifications/templates";

export type OutboxRow = {
  id: string;
  user_id: string | null;
  phone: string | null;
  email: string | null;
  type: string;
  channel: "in_app" | "push" | "email" | "sms" | "whatsapp";
  payload: Record<string, unknown>;
};
export type PushSubscriptionRow = { id: string; endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url: string; type: string; id: string };
export type Outcome = { status: "sent" | "failed" | "skipped"; error: string | null };

export type DeliverDeps = {
  /** "skipped" when no email provider is configured. */
  sendEmail(to: string, subject: string, html: string, text: string): Promise<"sent" | "skipped">;
  /** "gone" when the browser has unsubscribed (the subscription should be removed). */
  sendPush(sub: PushSubscriptionRow, msg: PushMessage): Promise<"ok" | "gone">;
  pushSubscriptions(userId: string): Promise<PushSubscriptionRow[]>;
  deleteSubscription(id: string): Promise<void>;
  /** The email the guest proved for the booking/order this message is about (else for this phone). */
  guestEmail(phone: string, payload: Record<string, unknown>): Promise<string | null>;
  appUrl: string;
  dev: boolean;
  log(line: string): void;
};

const NO_EMAIL = "لا يوجد مزود بريد";

async function pushAll(row: OutboxRow, d: DeliverDeps): Promise<number> {
  if (!row.user_id) return 0;
  const t = notificationText(row.type, row.payload);
  const msg: PushMessage = { title: t.title, body: t.body, url: t.href ?? "/", type: row.type, id: row.id };
  let delivered = 0;
  for (const sub of await d.pushSubscriptions(row.user_id)) {
    try {
      if ((await d.sendPush(sub, msg)) === "gone") await d.deleteSubscription(sub.id);
      else delivered++;
    } catch {
      // One browser's push service being down must not hold back the rest.
    }
  }
  return delivered;
}

async function email(row: OutboxRow, to: string, d: DeliverDeps): Promise<Outcome> {
  const t = notificationText(row.type, row.payload);
  const link = t.href ? `\n${d.appUrl.replace(/\/$/, "")}${t.href}` : "";
  const result = await d.sendEmail(to, t.title, emailHtml(t, d.appUrl), `${t.body}${link}`);
  if (result === "skipped") {
    if (d.dev && row.type === "otp") d.log(`[dev] OTP for ${to}: ${String(row.payload.code ?? "")}`);
    return { status: "skipped", error: NO_EMAIL };
  }
  return { status: "sent", error: null };
}

/** Delivers one claimed outbox row. Never throws: a failure is the row's outcome. */
export async function deliverRow(row: OutboxRow, d: DeliverDeps): Promise<Outcome> {
  try {
    switch (row.channel) {
      case "in_app":
        try {
          await pushAll(row, d);
        } catch {
          // The bell still shows it.
        }
        return { status: "sent", error: null };
      case "push":
        return (await pushAll(row, d)) > 0 ? { status: "sent", error: null } : { status: "skipped", error: "لا توجد أجهزة مشتركة" };
      case "email":
        if (!row.email) return { status: "failed", error: "لا يوجد بريد للمستلم" };
        return await email(row, row.email, d);
      case "sms": {
        // A code goes only where it was asked for: never redirect an SMS code to an email.
        const to = row.phone && row.type !== "otp" ? await d.guestEmail(row.phone, row.payload) : null;
        if (!to) return { status: "skipped", error: "لا يوجد مزود SMS" };
        return await email(row, to, d);
      }
      case "whatsapp":
        return { status: "skipped", error: "لا يوجد مزود واتساب" };
      default:
        return { status: "failed", error: "قناة غير معروفة" };
    }
  } catch (e) {
    return { status: "failed", error: (e as Error).message.slice(0, 500) || "خطأ غير معروف" };
  }
}

type IO = import("@/lib/notifications/adapters.server").OutboxIO;
const live = async (): Promise<IO> => (await import("@/lib/notifications/adapters.server")).liveIO();

/** Sends up to `limit` queued rows. Each row's outcome is recorded on its own. */
export async function processOutbox(limit = 50, io?: IO): Promise<{ claimed: number; sent: number; skipped: number; failed: number }> {
  const o = io ?? (await live());
  const rows = await o.claim(limit);
  const counts = { claimed: rows.length, sent: 0, skipped: 0, failed: 0 };
  const queue = [...rows];
  // Two at a time: the email provider allows about two requests a second.
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const outcome = await deliverRow(row, o.deps);
      counts[outcome.status]++;
      try {
        await o.finish(row.id, outcome);
      } catch (e) {
        // Left in "sending": it is requeued after 10 minutes.
        console.error("outbox finish", row.id, (e as Error).message);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return counts;
}

/** Sends one row right away (an OTP the guest is waiting for). Never throws. */
export async function deliverNow(id: string, io?: IO): Promise<Outcome | null> {
  try {
    const o = io ?? (await live());
    const row = await o.claimOne(id);
    if (!row) return null;
    const outcome = await deliverRow(row, o.deps);
    await o.finish(row.id, outcome);
    return outcome;
  } catch (e) {
    console.error("outbox deliverNow", (e as Error).message);
    return null;
  }
}
