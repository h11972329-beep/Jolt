"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, MapPin, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toaster";
import { actOnOrder, type OrderAction } from "@/app/provider/orders/actions";
import type { OrderStatus } from "@/lib/status";

const DONE: Record<OrderAction, string> = {
  accept: "قبلت الطلب", reject: "اعتذرت عن الطلب", on_the_way: "أبلغنا العميل أنك في الطريق", arrived: "أبلغنا العميل بوصولك", complete: "اكتملت الخدمة",
};

/** The provider's next step for an order; rejecting takes an optional reason and completing asks first. */
export function OrderActions({ orderId, status }: { orderId: string; status: OrderStatus }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<"reject" | "complete" | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  function go(action: OrderAction) {
    start(async () => {
      const r = await actOnOrder(orderId, action, action === "reject" ? note : undefined);
      if (!r.ok) { setError(r.message ?? null); toast.error(r.message ?? ""); router.refresh(); return; }
      toast.success(DONE[action]);
      setDialog(null);
      setError(null);
      router.refresh();
    });
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status === "awaiting_provider" && <>
          <Button onClick={() => go("accept")} loading={pending && !dialog} className="flex-1"><Check aria-hidden /> قبول الطلب</Button>
          <Button variant="outline" onClick={() => setDialog("reject")}><X aria-hidden /> اعتذار</Button>
        </>}
        {status === "accepted" && <Button onClick={() => go("on_the_way")} loading={pending} className="w-full"><Truck aria-hidden /> انطلقت — في الطريق</Button>}
        {status === "on_the_way" && <Button onClick={() => go("arrived")} loading={pending} className="w-full"><MapPin aria-hidden /> وصلت</Button>}
        {status === "arrived" && <Button onClick={() => setDialog("complete")} className="w-full"><CheckCheck aria-hidden /> اكتملت الخدمة</Button>}
      </div>
      {error && !dialog && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          {dialog === "reject" && (
            <div className="space-y-4">
              <DialogTitle>الاعتذار عن الطلب؟</DialogTitle>
              <DialogDescription>يُبلَّغ العميل فوراً بأنك لا تستطيع تنفيذ الطلب.</DialogDescription>
              <div>
                <Label htmlFor="reject-note">سبب الاعتذار (اختياري)</Label>
                <Textarea id="reject-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              {error && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div className="flex gap-2">
                <Button variant="danger" onClick={() => go("reject")} loading={pending}>تأكيد الاعتذار</Button>
                <Button variant="ghost" onClick={() => setDialog(null)}>تراجع</Button>
              </div>
            </div>
          )}
          {dialog === "complete" && (
            <div className="space-y-4">
              <DialogTitle>تأكيد اكتمال الخدمة؟</DialogTitle>
              <DialogDescription>بعد التأكيد تُسجَّل العمولة وحصة المالك المستحقة عليك من المبلغ النقدي.</DialogDescription>
              {error && <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div className="flex gap-2">
                <Button onClick={() => go("complete")} loading={pending}>نعم، اكتملت</Button>
                <Button variant="ghost" onClick={() => setDialog(null)}>تراجع</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
