"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { COMPLAINT_KINDS, COMPLAINT_KIND_LABEL, complaintSchema } from "@/lib/oversight/oversight";

/** «تقديم شكوى» on an order: the kind and a description go to Jolt's admins and the other party. */
export function ComplaintDialog({ action, order, side }: { action: OrderAction; order: string; side: "owner" | "supplier" }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { state, run, pending } = useOrderAction(action, () => setOpen(false));
  const id = `complaint-${order}`;
  return (
    <>
      <Button type="button" variant="outline" onClick={() => { setError(null); setOpen(true); }}>تقديم شكوى</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>تقديم شكوى على الطلب</DialogTitle>
          <DialogDescription>تصل شكواك إلى إدارة Jolt و{side === "owner" ? "المورد" : "مالك الشاليه"}، ويمكنكم تبادل الرسائل حتى تُغلق.</DialogDescription>
          <form action={run} className="mt-4 space-y-4" noValidate onSubmit={(e) => {
            const fd = new FormData(e.currentTarget);
            const r = complaintSchema.safeParse({ kind: fd.get("kind") ?? undefined, description: fd.get("description") });
            if (!r.success) { e.preventDefault(); setError(purchaseErrorMessage(r.error.issues[0]?.message)); } else setError(null);
          }}>
            <input type="hidden" name="order" value={order} />
            <input type="hidden" name="side" value={side} />
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">نوع المشكلة</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {COMPLAINT_KINDS.map((k) => (
                  <label key={k} className="flex items-center gap-2 rounded-control border border-line px-3 py-2 text-sm">
                    <input type="radio" name="kind" value={k} /> {COMPLAINT_KIND_LABEL[k]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <Label htmlFor={id} required>وصف المشكلة</Label>
              <Textarea id={id} name="description" rows={4} maxLength={2000} />
            </div>
            {(error || (!state.ok && state.message)) && <FieldError>{error ?? state.message}</FieldError>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>تراجع</Button>
              <Button type="submit" loading={pending}>إرسال الشكوى</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
