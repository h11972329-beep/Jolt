"use client";
import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import type { ActionResult } from "@/lib/partners/inquiries";

type Action = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
const INITIAL: ActionResult = { ok: false };

/** A message with up to 5 attachments; clears itself after a successful send. */
export function MessageForm({ action, hidden, label = "رسالتك", submit = "إرسال", placeholder }: {
  action: Action; hidden: Record<string, string | number>; label?: string; submit?: string; placeholder?: string;
}) {
  const [state, run, pending] = useActionState(action, INITIAL);
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (state.ok) {
      form.current?.reset();
      router.refresh();
    }
  }, [state, router]);
  return (
    <form ref={form} action={run} className="space-y-2">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="block text-sm font-semibold text-ink" htmlFor="inquiry-body">{label}</label>
      <textarea id="inquiry-body" name="body" rows={4} maxLength={2000} placeholder={placeholder} className={cn(fieldClass, "min-h-28 py-2")} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-1.5 text-sm text-jolt">
          <Paperclip className="size-4" aria-hidden />
          <span>إرفاق صور أو PDF (حتى 5 ملفات، 10 ميجابايت للملف)</span>
          <input type="file" name="files" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" />
        </label>
        <Button type="submit" loading={pending}>{submit}</Button>
      </div>
      {!state.ok && state.message && <p role="alert" className="text-sm font-semibold text-danger">{state.message}</p>}
    </form>
  );
}

/** «إغلاق المحادثة»; a new message reopens it. */
export function CloseForm({ action, inquiry }: { action: Action; inquiry: string }) {
  const [state, run, pending] = useActionState(action, INITIAL);
  return (
    <form action={run} className="flex items-center gap-2">
      <input type="hidden" name="inquiry" value={inquiry} />
      <Button type="submit" variant="outline" size="sm" loading={pending}>إغلاق المحادثة</Button>
      {state.message && <span role={state.ok ? "status" : "alert"} className="text-xs text-muted">{state.message}</span>}
    </form>
  );
}
