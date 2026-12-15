"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { NEGOTIATION_STATUS_LABEL, NEGOTIATION_STATUS_TONE, negotiationActions, type NegotiationView } from "@/lib/negotiations/negotiations";
import { OfferTimeline } from "./offer-timeline";
import { OfferForm } from "./offer-form";
import { QuoteCard } from "./quote-card";

export type NegotiationActions = { counter: OrderAction; accept: OrderAction; decline: OrderAction; withdraw: OrderAction };

function AcceptButton({ action, id }: { action: OrderAction; id: string }) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-1">
      <input type="hidden" name="negotiation" value={id} />
      <Button type="submit" variant="success" loading={pending}>قبول العرض</Button>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}

function ReasonButton({ action, id, label, title, confirm, description }: {
  action: OrderAction; id: string; label: string; title: string; confirm: string; description: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { state, run, pending } = useOrderAction(action, () => { setOpen(false); setText(""); });
  const field = `reason-${label}-${id}`;
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
          <form action={run} className="mt-4 space-y-4">
            <input type="hidden" name="negotiation" value={id} />
            <div>
              <Label htmlFor={field} required>السبب</Label>
              <Textarea id={field} name="reason" rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
            </div>
            {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>تراجع</Button>
              <Button type="submit" variant="danger" loading={pending} disabled={text.trim().length < 3}>{confirm}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One negotiation: status, whose turn, every offer, the allowed actions, and the binding quote once agreed. */
export function NegotiationPanel({ view, actions, orderBase }: { view: NegotiationView; actions: NegotiationActions; orderBase?: string }) {
  const can = negotiationActions(view);
  const other = view.role === "owner" ? "المورد" : "مالك الشاليه";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={NEGOTIATION_STATUS_TONE[view.status]}>{NEGOTIATION_STATUS_LABEL[view.status]}</Badge>
        <span dir="ltr" className="font-mono text-xs text-muted">{view.reference}</span>
        <span className="text-muted">· {view.role === "owner" ? view.supplierName : view.ownerName} · {view.city}</span>
      </div>
      {view.status === "open" && (
        <p className={`rounded-control px-4 py-3 text-sm font-semibold ${can.counter ? "bg-jolt-50 text-jolt" : "bg-ink/[0.04] text-muted"}`}>
          {can.counter ? "دورك للرد" : `بانتظار رد ${other}`}
        </p>
      )}
      {view.endReason && view.status !== "open" && <p className="text-sm text-muted">السبب: {view.endReason}</p>}
      {view.quote && (
        <QuoteCard quote={view.quote} canBuy={can.buy} orderHref={view.orderId && orderBase ? `${orderBase}/${view.orderId}` : null} />
      )}
      <section aria-labelledby={`offers-${view.id}`} className="space-y-2">
        <h2 id={`offers-${view.id}`} className="font-bold text-ink">العروض</h2>
        <OfferTimeline offers={view.offers} role={view.role} />
      </section>
      {(can.accept || can.withdraw) && (
        <div className="flex flex-wrap items-start gap-2">
          {can.accept && <AcceptButton action={actions.accept} id={view.id} />}
          {can.decline && (
            <ReasonButton action={actions.decline} id={view.id} label="رفض" title="رفض العرض وإنهاء التفاوض" confirm="رفض وإنهاء"
              description="ينتهي التفاوض ولا يمكن الرجوع إليه، ويصل السبب للطرف الآخر." />
          )}
          {can.withdraw && (
            <ReasonButton action={actions.withdraw} id={view.id} label="انسحاب" title="الانسحاب من التفاوض" confirm="انسحاب"
              description="ينتهي التفاوض لكلا الطرفين." />
          )}
        </div>
      )}
      {can.accept && <p className="text-xs text-muted">قبول العرض يصدر عرض سعر نهائي ملزم بنفس الشروط، ولا يعني الدفع.</p>}
      {can.counter && view.role !== "admin" && <OfferForm role={view.role} view={view} action={actions.counter} />}
    </div>
  );
}
