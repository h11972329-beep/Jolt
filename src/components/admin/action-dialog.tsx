"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toaster";

export type ActionState = { ok: boolean; message: string; at: number };
export type AdminAction = (prev: ActionState, form: FormData) => Promise<ActionState>;

type Props = {
  label: string; title: string; description?: string; fields: Record<string, string>; action: AdminAction;
  /** A text the admin writes (reason, note, resolution); `min` characters when required. */
  note?: { label: string; name?: string; required: boolean; min?: number; max?: number };
  confirm?: string; variant?: "primary" | "outline" | "danger"; size?: "sm" | "md";
};

/** A button that opens a confirmation dialog and submits `fields` (and an optional note) to a server action. */
export function ActionDialog({ label, title, description, fields, action, note, confirm = "تأكيد", variant = "primary", size = "sm" }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, { ok: false, message: "", at: 0 });
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.ok) { setOpen(false); setText(""); toast.success(state.message || "تم"); }
  }
  const short = !!note?.required && text.trim().length < (note.min ?? 3);
  const id = `ad-${Object.values(fields).join("-")}-${label}`;
  return (
    <>
      <Button type="button" size={size} variant={variant === "danger" ? "outline" : variant} onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
          <form action={formAction} className="mt-4 space-y-4">
            {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            {note && (
              <div>
                <Label htmlFor={id} required={note.required}>{note.label}{note.required ? "" : " (اختياري)"}</Label>
                <Textarea id={id} name={note.name ?? "note"} rows={3} maxLength={note.max ?? 500} value={text} onChange={(e) => setText(e.target.value)} />
              </div>
            )}
            {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>إلغاء</Button>
              <Button type="submit" variant={variant === "danger" ? "danger" : "primary"} loading={pending} disabled={short}>{confirm}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
