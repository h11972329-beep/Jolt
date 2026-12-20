import "server-only";
import webpush from "web-push";
import nodemailer from "nodemailer";
import { mailerFor, sendWith, type MailDeps } from "@/lib/notifications/email";
import { env } from "@/lib/env";
import { siteUrl } from "@/lib/site-url";
import { createAdminSupabase } from "@/lib/supabase/admin";
import type { DeliverDeps, OutboxRow, Outcome } from "@/lib/notifications/deliver.server";

export type OutboxIO = {
  claim(limit: number): Promise<OutboxRow[]>;
  claimOne(id: string): Promise<OutboxRow | null>;
  finish(id: string, o: Outcome): Promise<void>;
  deps: DeliverDeps;
};

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
const deps: MailDeps = {
  // One connection pool per server instance; Gmail limits connections.
  smtp: (o) => (transport ??= nodemailer.createTransport({ ...o, pool: true, maxConnections: 2, connectionTimeout: 10_000, socketTimeout: 15_000 })),
  fetch: (...a) => fetch(...a),
};

async function sendEmail(to: string, subject: string, html: string, text: string): Promise<"sent" | "skipped"> {
  return sendWith(mailerFor(env()), { to, subject, html, text }, deps);
}

/** Push services need a contact: the configured one, else the site's https address; none means no push. */
export function vapidSubject(configured: string | undefined, site: string): string | null {
  return configured ?? (site.startsWith("https://") ? site : null);
}

let vapidReady: boolean | null = null;
function vapid(): boolean {
  if (vapidReady !== null) return vapidReady;
  const e = env();
  const subject = vapidSubject(e.VAPID_SUBJECT, siteUrl());
  vapidReady = Boolean(e.NEXT_PUBLIC_VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY && subject);
  if (vapidReady) webpush.setVapidDetails(subject!, e.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, e.VAPID_PRIVATE_KEY!);
  return vapidReady;
}

/** The real database and providers. */
export function liveIO(): OutboxIO {
  const db = createAdminSupabase();
  const must = <T>(r: { data: T; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  return {
    claim: async (limit) => must(await db.rpc("claim_notifications", { p_limit: limit })) as OutboxRow[],
    claimOne: async (id) => ((must(await db.rpc("claim_notification", { p_id: id })) as OutboxRow[])[0] ?? null),
    finish: async (id, o) => void must(await db.rpc("finish_notification", { p_id: id, p_status: o.status, p_error: o.error })),
    deps: {
      sendEmail,
      sendPush: async (sub, msg) => {
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(msg), { TTL: 86_400 });
          return "ok";
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) return "gone";
          throw new Error(`push ${code ?? "error"}`);
        }
      },
      pushSubscriptions: async (userId) =>
        vapid() ? (must(await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId)) ?? []) : [],
      deleteSubscription: async (id) => void must(await db.from("push_subscriptions").delete().eq("id", id)),
      guestEmail: async (phone, payload) =>
        (must(await db.rpc("guest_email_for_message", { p_phone: phone, p_payload: payload })) as string | null) ?? null,
      appUrl: siteUrl(),
      dev: env().APP_ENV === "development",
      log: (line) => console.info(line),
    },
  };
}
