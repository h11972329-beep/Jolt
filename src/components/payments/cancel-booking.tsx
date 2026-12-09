"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatSAR } from "@/lib/money";

export type CancelPreview = { pct: number; refund: number; paid: number };
export type CancelState = { ok: boolean; message?: string };

/** «إلغاء الحجز» for a paid booking: shows what the cancellation policy refunds before the guest confirms. */
export function CancelBooking({ preview, cancel }: { preview: CancelPreview; cancel: (prev: CancelState, fd: FormData) => Promise<CancelState> }) {
  const [open, setOpen] = useState(false);
  const [state, action, cancelling] = useActionState<CancelState, FormData>(cancel, { ok: false });
  const refundText = preview.refund > 0
    ? `سيُعاد لك ${formatSAR(preview.refund)} (${preview.pct}٪) من ${formatSAR(preview.paid)} حسب سياسة الإلغاء.`
    : "لا يُسترد أي مبلغ عند الإلغاء الآن حسب سياسة الإلغاء.";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full text-red-700">إلغاء الحجز</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>إلغاء الحجز</DialogTitle>
        <DialogDescription>لا يمكن التراجع عن الإلغاء، وتُتاح التواريخ لغيرك.</DialogDescription>
        <p className="mt-4 rounded-control bg-canvas px-3 py-2 text-sm text-ink">{refundText}</p>
        <form action={action} className="mt-5 flex flex-wrap gap-2">
          <Button type="submit" variant="danger" loading={cancelling}>تأكيد الإلغاء</Button>
          <DialogClose asChild><Button type="button" variant="ghost">تراجع</Button></DialogClose>
        </form>
        {state.message && <p role="alert" className="mt-3 rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{state.message}</p>}
      </DialogContent>
    </Dialog>
  );
}
