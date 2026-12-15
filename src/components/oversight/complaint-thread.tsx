"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import {
  COMPLAINT_KIND_LABEL, COMPLAINT_SIDE_LABEL, COMPLAINT_STATUS_LABEL, COMPLAINT_STATUS_TONE, type Complaint,
} from "@/lib/oversight/oversight";

const when = (iso: string) => (iso ? new Date(iso).toLocaleString("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }) : "");

/** A complaint's header, its messages in order, the admin's decision once closed, and a reply box while open. */
export function ComplaintThread({ complaint: k, send }: { complaint: Complaint; send: OrderAction }) {
  const [body, setBody] = useState("");
  const { state, run, pending } = useOrderAction(send, () => setBody(""));
  const id = `complaint-reply-${k.id}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={COMPLAINT_STATUS_TONE[k.status]}>{COMPLAINT_STATUS_LABEL[k.status]}</Badge>
        <span className="text-sm text-muted">{COMPLAINT_KIND_LABEL[k.kind]} · قدّمها {COMPLAINT_SIDE_LABEL[k.side]} · الطلب {k.orderReference}</span>
      </div>
      {k.decisionNote && !k.open && (
        <section className="rounded-control bg-jolt-50 px-4 py-3 text-sm">
          <h2 className="font-bold text-ink">قرار إدارة Jolt</h2>
          <p className="mt-1 whitespace-pre-line leading-7">{k.decisionNote}</p>
        </section>
      )}
      <ol className="space-y-3">
        {k.messages.map((m, i) => (
          <li key={i} className={`rounded-card border p-3 text-sm ${m.side === "admin" ? "border-jolt/30 bg-jolt-50" : "border-line bg-white"}`}>
            <p className="mb-1 flex justify-between gap-2 text-xs text-muted"><span className="font-semibold text-ink">{COMPLAINT_SIDE_LABEL[m.side]}</span><span>{when(m.at)}</span></p>
            <p className="whitespace-pre-line leading-7">{m.body}</p>
          </li>
        ))}
      </ol>
      {k.open ? (
        <form action={run} className="space-y-2">
          <input type="hidden" name="complaint" value={k.id} />
          <Label htmlFor={id}>رسالة جديدة</Label>
          <Textarea id={id} name="body" rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
          <Button type="submit" loading={pending} disabled={!body.trim()}>إرسال</Button>
        </form>
      ) : <p className="text-sm text-muted">أُغلقت الشكوى. إن تكررت المشكلة يمكنك تقديم شكوى جديدة من صفحة الطلب.</p>}
    </div>
  );
}
