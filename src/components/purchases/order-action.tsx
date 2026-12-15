"use client";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toaster";

export type OrderAction = (prev: { ok: boolean; message?: string }, fd: FormData) => Promise<{ ok: boolean; message?: string }>;
type State = { ok: boolean; message?: string };

/** Runs a server action, then toasts and refreshes the page on success. */
export function useOrderAction(action: OrderAction, onDone?: () => void) {
  const router = useRouter();
  const [state, run, pending] = useActionState<State, FormData>(action, { ok: false });
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.ok) { toast.success(state.message || "تم"); onDone?.(); router.refresh(); }
  }
  return { state, run, pending };
}

/** One button that posts the order id (and optional fields) to an action. */
export function OrderButton({ action, order, label, fields = {}, variant = "primary" }: {
  action: OrderAction; order: string; label: string; fields?: Record<string, string>; variant?: "primary" | "outline";
}) {
  const { state, run, pending } = useOrderAction(action);
  return (
    <form action={run} className="space-y-1">
      <input type="hidden" name="order" value={order} />
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Button type="submit" variant={variant} loading={pending}>{label}</Button>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
    </form>
  );
}

/** Cancel or return with a written reason. */
export function ReasonDialog({ action, order, kind, label, title, confirm, description }: {
  action: OrderAction; order: string; kind: "cancelled" | "returned"; label: string; title: string; confirm: string; description?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { state, run, pending } = useOrderAction(action, () => { setOpen(false); setText(""); });
  const id = `reason-${kind}-${order}`;
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
          <form action={run} className="mt-4 space-y-4">
            <input type="hidden" name="order" value={order} />
            <input type="hidden" name="kind" value={kind} />
            <div>
              <Label htmlFor={id} required>السبب</Label>
              <Textarea id={id} name="reason" rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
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
