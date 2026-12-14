"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { prepareInquiryUploads } from "@/lib/partners/actions";
import { checkFiles, INQUIRY_BUCKET } from "@/lib/partners/inquiry-files";
import { createBrowserSupabase } from "@/lib/supabase/client";
import type { ActionResult } from "@/lib/partners/inquiries";

type Action = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
const INITIAL: ActionResult = { ok: false };
const UPLOAD_FAILED = "تعذّر رفع المرفقات، حاول مرة أخرى.";

/**
 * A message with up to 5 attachments; clears itself after a successful send. Files never pass through
 * the server action: once the server's checks pass it gives signed links, the browser uploads to them,
 * and the action receives only the text and the stored paths.
 */
export function MessageForm({ action, hidden, label = "رسالتك", submit = "إرسال", placeholder }: {
  action: Action; hidden: Record<string, string | number>; label?: string; submit?: string; placeholder?: string;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [state, run, pending] = useActionState(async (prev: ActionResult, fd: FormData): Promise<ActionResult> => {
    fd.delete("files");
    if (files.length) {
      const bad = checkFiles(files);
      if (bad) return { ok: false, message: bad };
      const target = { product: String(fd.get("product") ?? ""), city: String(fd.get("city") ?? ""), inquiry: String(fd.get("inquiry") ?? "") };
      const ready = await prepareInquiryUploads(target, files.map((f) => ({ type: f.type, size: f.size })));
      if (!ready.ok) return ready;
      const bucket = createBrowserSupabase().storage.from(INQUIRY_BUCKET);
      try {
        const results = await Promise.all(ready.uploads.map((u, i) =>
          bucket.uploadToSignedUrl(u.path, u.token, files[i], { contentType: files[i].type })));
        if (results.some((r) => r.error)) return { ok: false, message: UPLOAD_FAILED };
      } catch {
        return { ok: false, message: UPLOAD_FAILED };
      }
      fd.set("inquiry", ready.inquiryId);
      fd.set("paths", JSON.stringify(ready.uploads.map((u) => u.path)));
    }
    const result = await action(prev, fd);
    if (result.ok) setFiles([]);
    return result;
  }, INITIAL);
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
          <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only"
            onChange={(e) => setFiles(Array.from(e.currentTarget.files ?? []).filter((f) => f.size > 0))} />
        </label>
        <Button type="submit" loading={pending}>{submit}</Button>
      </div>
      {files.length > 0 && <p className="text-xs text-muted">{files.map((f) => f.name).join("، ")}</p>}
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
