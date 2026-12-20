import type { Env } from "@/lib/env";

/** Where email goes out: Resend on a verified domain, else a Gmail account with an app password, else nowhere. */
export type Mailer =
  | { kind: "resend"; key: string; from: string }
  | { kind: "gmail"; user: string; pass: string; from: string };

export function mailerFor(e: Env): Mailer | null {
  if (e.RESEND_API_KEY && e.EMAIL_FROM) return { kind: "resend", key: e.RESEND_API_KEY, from: e.EMAIL_FROM };
  if (e.GMAIL_USER && e.GMAIL_APP_PASSWORD) return { kind: "gmail", user: e.GMAIL_USER, pass: e.GMAIL_APP_PASSWORD, from: `Jolt <${e.GMAIL_USER}>` };
  return null;
}

export type Mail = { to: string; subject: string; html: string; text: string };
type SmtpOptions = { host: string; port: number; secure: boolean; auth: { user: string; pass: string } };
export type MailDeps = {
  smtp: (o: SmtpOptions) => { sendMail(m: Mail & { from: string }): Promise<unknown> };
  fetch: typeof fetch;
};

export async function sendWith(m: Mailer | null, mail: Mail, deps: MailDeps): Promise<"sent" | "skipped"> {
  if (!m) return "skipped";
  if (m.kind === "gmail") {
    await deps.smtp({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: m.user, pass: m.pass } })
      .sendMail({ from: m.from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
    return "sent";
  }
  const res = await deps.fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${m.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: m.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`email provider ${res.status}`);
  return "sent";
}
