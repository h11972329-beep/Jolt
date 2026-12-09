"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Ban, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toaster";
import { decideBooking } from "@/app/owner/(manage)/bookings/actions";
import type { BookingStatus } from "@/lib/status";

type Decision = "confirm" | "reject" | "cancel";
type Copy = { title: string; body: string; button: string; done: string; note: boolean };
const COPY: Record<Decision, Copy> = {
  confirm: { title: "قبول الحجز؟", body: "يصبح الحجز مؤكداً ويُبلَّغ الضيف. اتفق معه على طريقة الدفع.", button: "قبول الحجز", done: "تم قبول الحجز", note: false },
  reject: { title: "رفض الطلب؟", body: "تتحرر التواريخ ويُبلَّغ الضيف بالرفض.", button: "رفض الطلب", done: "تم رفض الطلب", note: true },
  cancel: { title: "إلغاء الحجز المؤكد؟", body: "تتحرر التواريخ ويُبلَّغ الضيف بالإلغاء. أي استرداد يتم بالاتفاق معه.", button: "إلغاء الحجز", done: "تم إلغاء الحجز", note: true },
};
// A booking paid through Jolt: nothing to agree on, and rejecting or cancelling refunds the guest in full (0024).
const PAID_BODY: Record<Decision, string> = {
  confirm: "دفع الضيف المبلغ عبر المنصة. يصبح الحجز مؤكداً ويُبلَّغ الضيف.",
  reject: "تتحرر التواريخ ويُبلَّغ الضيف بالرفض، ويُعاد للضيف المبلغ المدفوع كاملاً.",
  cancel: "تتحرر التواريخ ويُبلَّغ الضيف بالإلغاء، ويُعاد للضيف المبلغ المدفوع كاملاً.",
};

/** Accept / reject an open request, or cancel a confirmed booking; each asks first. */
export function BookingDecision({ bookingId, status, paymentStatus }: { bookingId: string; status: BookingStatus; paymentStatus: string }) {
  const paid = paymentStatus !== "unpaid";
  const body = (d: Decision) => (paid ? PAID_BODY[d] : COPY[d].body);
  const router = useRouter();
  const [open, setOpen] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const choices: Decision[] = status === "pending_approval" ? ["confirm", "reject"] : status === "confirmed" ? ["cancel"] : [];
  if (!choices.length) return null;
  function go(d: Decision) {
    start(async () => {
      const r = await decideBooking(bookingId, d, note);
      if (!r.ok) { setError(r.message); return; }
      toast.success(COPY[d].done);
      setOpen(null);
      router.refresh();
    });
  }
  return (
    <div className="flex flex-wrap gap-2">
      {choices.includes("confirm") && <Button onClick={() => { setError(null); setOpen("confirm"); }}><Check aria-hidden /> قبول الحجز</Button>}
      {choices.includes("reject") && <Button variant="outline" onClick={() => { setError(null); setOpen("reject"); }}><X aria-hidden /> رفض</Button>}
      {choices.includes("cancel") && <Button variant="outline" onClick={() => { setError(null); setOpen("cancel"); }}><Ban aria-hidden /> إلغاء الحجز</Button>}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          {open && (
            <div className="space-y-4">
              <DialogTitle>{COPY[open].title}</DialogTitle>
              <DialogDescription>{body(open)}</DialogDescription>
              {COPY[open].note && (
                <div>
                  <Label htmlFor="decision-note">ملاحظة للضيف (اختياري)</Label>
                  <Textarea id="decision-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
              )}
              {error && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div className="flex gap-2">
                <Button onClick={() => go(open)} loading={pending} variant={open === "confirm" ? "primary" : "danger"}>{COPY[open].button}</Button>
                <Button variant="ghost" onClick={() => setOpen(null)}>تراجع</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
