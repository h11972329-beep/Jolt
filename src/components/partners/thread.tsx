import { Lock } from "lucide-react";
import type { ActionResult, InquiryThread } from "@/lib/partners/inquiries";
import { CloseForm, MessageForm } from "./message-form";

type Action = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** One conversation: messages oldest first, then the reply form unless the product is gone. `embedded` sits inside an order page. */
export function InquiryThreadView({ thread: t, send, close, embedded }: { thread: InquiryThread; send: Action; close: Action; embedded?: boolean }) {
  const other = (sender: string) => (sender === "supplier" ? t.supplierName : t.ownerName);
  const canWrite = !t.locked && t.role !== "admin";
  return (
    <div className="space-y-4">
      {embedded ? (
        <h2 className="text-lg font-bold text-ink">المحادثة مع {t.role === "supplier" ? t.ownerName : t.supplierName}</h2>
      ) : (
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-white p-4">
        <div>
          <h1 className="text-lg font-bold text-ink">{t.productName}</h1>
          <p className="text-xs text-muted">
            {t.role === "supplier" ? `${t.ownerName} · ${t.city}` : `${t.supplierName} · ${t.city}`}
            {t.status === "closed" && " · مغلقة"}
          </p>
        </div>
        {canWrite && t.status === "open" && <CloseForm action={close} inquiry={t.id} />}
      </header>
      )}
      <ol className="space-y-3">
        {t.messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-card px-4 py-3 text-sm ${m.mine ? "ms-auto bg-jolt-50" : "me-auto border border-line bg-white"}`}>
            <p className="mb-1 flex gap-1 text-xs font-semibold text-muted"><span>{m.mine ? "أنت" : other(m.sender)}</span><span aria-hidden>·</span><time dateTime={m.at}>{time.format(new Date(m.at))}</time></p>
            {m.body && <p className="whitespace-pre-line leading-7 text-ink">{m.body}</p>}
            {m.files.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {m.files.map((f) => <li key={f.url}><a href={f.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-jolt underline">{f.name}</a></li>)}
              </ul>
            )}
          </li>
        ))}
      </ol>
      {t.locked ? (
        <p className="flex items-center gap-2 rounded-control bg-ink/[0.04] px-4 py-3 text-sm text-muted">
          <Lock className="size-4" aria-hidden /><span>لم يعد هذا المنتج متاحاً، لا يمكن إرسال رسائل جديدة.</span>
        </p>
      ) : canWrite && (
        <div className="rounded-card border border-line bg-white p-4">
          <MessageForm action={send} hidden={{ inquiry: t.id }} label={t.status === "closed" ? "رسالة جديدة تعيد فتح المحادثة" : "ردّك"} />
        </div>
      )}
    </div>
  );
}
