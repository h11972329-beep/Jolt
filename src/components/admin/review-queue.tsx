"use client";
import { useActionState, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toaster";

export type ReviewState = { ok: boolean; message?: string; at?: number };
export type QueueItem = { id: string; title: string; subtitle: string; details: { label: string; value: string }[]; images: string[] };
type Decision = { value: "approve" | "return" | "reject"; label: string; needsNote: boolean; question: string };

const DECISIONS: Record<"provider" | "service", Decision[]> = {
  provider: [
    { value: "approve", label: "اعتماد", needsNote: false, question: "اعتماد المورد وتفعيل حسابه؟" },
    { value: "return", label: "إعادة للتعديل", needsNote: true, question: "إعادة الطلب للمورد ليعدّله؟" },
  ],
  service: [
    { value: "approve", label: "اعتماد", needsNote: false, question: "نشر الخدمة للملاك؟" },
    { value: "reject", label: "رفض", needsNote: true, question: "إعادة الخدمة للمورد مع ملاحظة؟" },
  ],
};
const NOTE_MSG = "اكتب سبباً واضحاً للمورد";

export function ReviewQueue({ heading, kind, items, action }: {
  heading: string; kind: "provider" | "service"; items: QueueItem[];
  action: (prev: ReviewState, fd: FormData) => Promise<ReviewState>;
}) {
  const [open, setOpen] = useState<{ item: QueueItem; decision: Decision } | null>(null);
  const [noteError, setNoteError] = useState<string>();
  const [state, formAction, pending] = useActionState<ReviewState, FormData>(action, { ok: false });
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.ok) { setOpen(null); toast.success(state.message ?? "تم"); }
  }
  const choose = (item: QueueItem, decision: Decision) => { setNoteError(undefined); setOpen({ item, decision }); };

  return (
    <section aria-label={heading} className="rounded-card border border-line/70 bg-white p-5 shadow-soft">
      <h2 className="text-lg font-bold text-ink">{heading} {items.length > 0 && <span className="text-muted">({items.length})</span>}</h2>
      {items.length === 0 ? <p className="mt-3 text-sm text-muted">لا شيء بانتظار المراجعة الآن.</p> : (
        <ul className="mt-3 divide-y divide-line/70">
          {items.map((item) => (
            <li key={item.id} className="py-3">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                  <span>
                    <span className="block font-semibold text-ink">{item.title}</span>
                    <span className="block text-xs text-muted">{item.subtitle}</span>
                  </span>
                  <ChevronDown className="size-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
                  {item.details.map((d) => (
                    <div key={d.label} className="contents">
                      <dt className="text-muted">{d.label}</dt>
                      <dd className="whitespace-pre-line text-ink">{d.value}</dd>
                    </div>
                  ))}
                </dl>
                {item.images.length > 0 && (
                  <div className="mt-3 flex gap-2 overflow-x-auto">
                    {/* eslint-disable-next-line @next/next/no-img-element -- public storage URLs */}
                    {item.images.map((src, i) => <img key={src} src={src} alt={`صورة ${i + 1}`} className="h-20 w-28 shrink-0 rounded-control object-cover" loading="lazy" />)}
                  </div>
                )}
              </details>
              <div className="mt-3 flex gap-2">
                {DECISIONS[kind].map((d) => (
                  <Button key={d.value} type="button" size="sm" variant={d.needsNote ? "outline" : "primary"} onClick={() => choose(item, d)}>{d.label}</Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogTitle>{open?.decision.question}</DialogTitle>
          <DialogDescription>{open?.item.title}</DialogDescription>
          {open && (
            <form action={formAction} className="mt-4 space-y-4" noValidate onSubmit={(e) => {
              const note = String(new FormData(e.currentTarget).get("note") ?? "").trim();
              if (open.decision.needsNote && note.length < 3) { e.preventDefault(); setNoteError(NOTE_MSG); }
            }}>
              <input type="hidden" name="id" value={open.item.id} />
              <input type="hidden" name="decision" value={open.decision.value} />
              <div>
                <Label htmlFor="review-note" required={open.decision.needsNote}>ملاحظة للمورد{open.decision.needsNote ? "" : " (اختياري)"}</Label>
                <Textarea id="review-note" name="note" rows={3} maxLength={500} aria-invalid={noteError ? true : undefined} />
                {noteError && <FieldError>{noteError}</FieldError>}
                {!state.ok && state.message && <FieldError>{state.message}</FieldError>}
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setOpen(null)}>إلغاء</Button>
                <Button type="submit" variant={open.decision.needsNote ? "danger" : "primary"} loading={pending}>تأكيد</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
