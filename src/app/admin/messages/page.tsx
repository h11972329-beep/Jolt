import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session.server";
import { createServerSupabase } from "@/lib/supabase/server";
import { MessageForm } from "@/components/admin/message-form";
import { AUDIENCE_LABEL, type SentMessage } from "@/lib/admin/messages";
import { findAccounts, sendMessage } from "./actions";

export const metadata: Metadata = { title: "الرسائل" };
const when = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { timeZone: "Asia/Riyadh", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

export default async function AdminMessages() {
  await requireRole("admin");
  const sb = await createServerSupabase();
  const { data } = await sb.rpc("admin_messages");
  const sent: SentMessage[] = ((data ?? []) as Record<string, unknown>[]).map((m) => ({ id: String(m.id), audience: String(m.audience),
    title: String(m.title), body: String(m.body), recipients: Number(m.recipients ?? 0), createdAt: String(m.created_at), target: (m.target as string | null) ?? null }));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">الرسائل</h1>
        <p className="mt-1 text-sm text-muted">تظهر الرسالة في جرس الإشعارات، وتصل كإشعار على الجوال بصوت التنبيه لمن فعّل التنبيهات على جهازه.</p>
      </div>
      <MessageForm action={sendMessage} find={findAccounts} />
      <section aria-labelledby="sent-h" className="space-y-3">
        <h2 id="sent-h" className="text-lg font-bold text-ink">الرسائل المرسلة</h2>
        {sent.length === 0 ? <p className="text-sm text-muted">لم تُرسل رسائل بعد.</p> : (
          <ul className="divide-y divide-line rounded-card border border-line/70 bg-white px-5 shadow-soft">
            {sent.map((m) => (
              <li key={m.id} className="space-y-1 py-4">
                <p className="font-semibold text-ink">{m.title}</p>
                <p className="whitespace-pre-line text-sm text-ink/80">{m.body}</p>
                <p className="text-xs text-muted">
                  {m.audience === "user" ? `إلى ${m.target ?? "حساب محذوف"}` : `إلى ${AUDIENCE_LABEL[m.audience] ?? m.audience}`} · {m.recipients} مستلم · <time dateTime={m.createdAt}>{when.format(new Date(m.createdAt))}</time>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
