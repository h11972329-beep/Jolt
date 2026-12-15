"use client";
import { useState } from "react";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOrderAction, type OrderAction } from "@/components/purchases/order-action";
import { purchaseErrorMessage } from "@/lib/purchases/errors";
import { reportSchema } from "@/lib/oversight/oversight";

/** «إبلاغ عن عرض مضلل»: the reason reaches Jolt's admins only. */
export function ReportDialog({ action, product }: { action: OrderAction; product: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { state, run, pending } = useOrderAction(action, () => setOpen(false));
  const id = `report-${product}`;
  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => { setError(null); setOpen(true); }}>
        <Flag className="size-4" aria-hidden />إبلاغ عن عرض مضلل
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>إبلاغ عن عرض مضلل</DialogTitle>
          <DialogDescription>يصل بلاغك إلى إدارة Jolt وحدها لتراجع السعر أو الخصم المعلن، ولن يظهر اسمك للمورد.</DialogDescription>
          <form action={run} className="mt-4 space-y-4" noValidate onSubmit={(e) => {
            const r = reportSchema.safeParse({ reason: new FormData(e.currentTarget).get("reason") });
            if (!r.success) { e.preventDefault(); setError(purchaseErrorMessage(r.error.issues[0]?.message)); } else setError(null);
          }}>
            <input type="hidden" name="product" value={product} />
            <div>
              <Label htmlFor={id} required>سبب البلاغ</Label>
              <Textarea id={id} name="reason" rows={3} maxLength={500} placeholder="مثال: السعر قبل الخصم أعلى من سعر المورد الفعلي" />
            </div>
            {(error || (!state.ok && state.message)) && <FieldError>{error ?? state.message}</FieldError>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>تراجع</Button>
              <Button type="submit" loading={pending}>إرسال البلاغ</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
