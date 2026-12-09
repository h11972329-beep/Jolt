"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/cn";

export type OrderMessage = { sender: "guest" | "provider" | "admin"; body: string; created_at: string };
export type SendResult = { ok: boolean; message?: string };

const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" });
const WHO: Record<OrderMessage["sender"], string> = { guest: "العميل", provider: "مقدم الخدمة", admin: "فريق Jolt" };

/** The order's chat. `me` decides which bubbles sit on my side; closed orders show the thread read-only. */
export function MessageThread({ messages, me, send, closed }: {
  messages: OrderMessage[]; me: "guest" | "provider"; send: (body: string) => Promise<SendResult>; closed: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await send(body);
      if (!r.ok) { setError(r.message ?? null); return; }
      setBody("");
      setError(null);
      router.refresh();
    });
  }
  return (
    <div className="space-y-3">
      {messages.length === 0 ? (
        <p className="text-sm text-muted">لا توجد رسائل بعد</p>
      ) : (
        <ol className="space-y-2">
          {messages.map((m, i) => (
            <li key={i} className={cn("flex", m.sender === me ? "justify-start" : "justify-end")}>
              <div className={cn("max-w-[85%] rounded-card px-3 py-2 text-sm", m.sender === me ? "bg-jolt/10 text-ink" : "bg-canvas text-ink")}>
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <p className="mt-1 text-[11px] text-muted">{m.sender === me ? "أنت" : WHO[m.sender]} · {time.format(new Date(m.created_at))}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {closed ? (
        <p className="text-sm text-muted">انتهت المراسلة في هذا الطلب</p>
      ) : (
        <form onSubmit={submit} className="space-y-2">
          <label htmlFor="order-message" className="sr-only">رسالتك</label>
          <Textarea id="order-message" rows={2} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="اكتب رسالة…" error={error ?? undefined} />
          <Button type="submit" size="sm" loading={pending} disabled={!body.trim()}><Send aria-hidden /> إرسال</Button>
        </form>
      )}
    </div>
  );
}
