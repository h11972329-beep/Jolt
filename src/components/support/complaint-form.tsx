"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ComplaintState } from "@/lib/support/schemas";

type Props = { submit: (prev: ComplaintState, form: FormData) => Promise<ComplaintState>; heading: string; idPrefix?: string };

/** A complaint (subject and details); after it is sent the form clears and says so. */
export function ComplaintForm({ submit, heading, idPrefix = "cmp" }: Props) {
  const [state, action, pending] = useActionState<ComplaintState & { values?: Record<string, string> }, FormData>(async (p, f) => ({
    ...(await submit(p, f)), at: Date.now(), values: { subject: String(f.get("subject") ?? ""), body: String(f.get("body") ?? "") },
  }), { ok: false });
  const [sent, setSent] = useState(0);
  if (state.ok && state.at && state.at !== sent) setSent(state.at);
  const e = state.ok ? {} : (state.errors ?? {});
  const v = state.ok ? {} : (state.values ?? {});
  return (
    <form action={action} noValidate className="space-y-4" key={sent} aria-label={heading}>
      {sent > 0 && <p role="status" className="rounded-control bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">وصلت شكواك، سنرد عليك قريباً.</p>}
      <div>
        <Label htmlFor={`${idPrefix}-subject`} required>العنوان</Label>
        <Input id={`${idPrefix}-subject`} name="subject" maxLength={120} defaultValue={v.subject} error={e.subject} />
      </div>
      <div>
        <Label htmlFor={`${idPrefix}-body`} required>التفاصيل</Label>
        <Textarea id={`${idPrefix}-body`} name="body" rows={4} maxLength={2000} defaultValue={v.body} error={e.body} />
      </div>
      {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
      <Button type="submit" loading={pending}>إرسال الشكوى</Button>
    </form>
  );
}
